import { NextResponse } from 'next/server';
import mongoose from 'mongoose';
import { connectDB } from '@/lib/mongodb';
import { getSessionUser } from '@/lib/auth';
import { Flashcard } from '@/models/Flashcard';
import { SharedWord } from '@/models/SharedWord';
import { User } from '@/models/User';
import { upsertSharedWord } from '@/lib/sharedWords';

export const dynamic = 'force-dynamic';

function serializeCard(doc: {
  _id: unknown;
  word: string;
  meanings: { text: string; type?: string; phonetic?: string }[];
  learned: boolean;
  starred?: boolean;
  note?: string;
  reviewCount?: number;
  wrongCount?: number;
  nextReviewAt?: Date | string | null;
}) {
  return {
    id: String(doc._id),
    word: doc.word,
    meanings: doc.meanings.map((m) => ({
      text: m.text,
      ...(m.type ? { type: m.type } : {}),
      ...(m.phonetic ? { phonetic: m.phonetic } : {}),
    })),
    learned: !!doc.learned,
    starred: !!doc.starred,
    note: doc.note || '',
    reviewCount: doc.reviewCount || 0,
    wrongCount: doc.wrongCount || 0,
    nextReviewAt: doc.nextReviewAt ? new Date(doc.nextReviewAt).toISOString() : null,
  };
}

export async function GET() {
  try {
    const session = await getSessionUser();
    if (!session) {
      return NextResponse.json({ error: 'Chưa đăng nhập.' }, { status: 401 });
    }

    await connectDB();
    const userId = new mongoose.Types.ObjectId(session.userId);

    const [docs, user, sharedDocs] = await Promise.all([
      Flashcard.find({ userId })
        .sort({ sortOrder: 1, createdAt: -1 })
        .select('word wordLower meanings learned starred note reviewCount wrongCount nextReviewAt sortOrder')
        .lean(),
      User.findById(userId).select('username daily dailyGoal').lean(),
      SharedWord.find({}).sort({ createdAt: -1 }).select('word wordLower meanings').lean(),
    ]);

    let serializedCards = docs.map(serializeCard);
    if (sharedDocs.length) {
      const existingWords = new Set(docs.map((d) => (d.wordLower || d.word.toLowerCase()).trim()));
      const missingShared = sharedDocs.filter(
        (sw) => sw.wordLower && !existingWords.has(sw.wordLower.trim())
      );
      if (missingShared.length) {
        let minSortOrder = docs.reduce(
          (min, d) => (typeof d.sortOrder === 'number' && d.sortOrder < min ? d.sortOrder : min),
          1
        );
        const toInsert = missingShared.map((sw) => {
          minSortOrder -= 1;
          return {
            userId,
            word: sw.word,
            wordLower: sw.wordLower,
            meanings: sw.meanings.map((m) => ({
              text: m.text,
              type: m.type || '',
              phonetic: m.phonetic || '',
            })),
            learned: false,
            starred: false,
            note: '',
            reviewCount: 0,
            wrongCount: 0,
            sortOrder: minSortOrder,
          };
        });
        const inserted = await Flashcard.insertMany(toInsert, { ordered: false });
        serializedCards = [...inserted.map(serializeCard), ...serializedCards];
      }
    }

    return NextResponse.json(
      {
        cards: serializedCards,
        daily: user?.daily || { streak: 0, lastDate: '', todayCount: 0 },
        dailyGoal: user?.dailyGoal || 20,
      },
      {
        headers: {
          'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
        },
      }
    );
  } catch (err) {
    console.error('GET /api/cards error:', err);
    return NextResponse.json({ error: 'Không thể tải danh sách thẻ.' }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const session = await getSessionUser();
    if (!session) {
      return NextResponse.json({ error: 'Chưa đăng nhập.' }, { status: 401 });
    }

    const body = await req.json();
    const word = String(body?.word ?? '').trim();
    const note = typeof body?.note === 'string' ? body.note.trim().slice(0, 400) : '';
    const rawMeanings = Array.isArray(body?.meanings) ? body.meanings : [];
    const meanings = rawMeanings
      .map((m: { text?: unknown; type?: unknown; phonetic?: unknown }) => ({
        text: String(m?.text ?? '').trim(),
        type: String(m?.type ?? '').trim(),
        phonetic: String(m?.phonetic ?? '').trim(),
      }))
      .filter((m: { text: string }) => m.text.length > 0);

    if (!word || !meanings.length) {
      return NextResponse.json(
        { error: 'Vui lòng nhập từ và ít nhất một nghĩa.' },
        { status: 400 }
      );
    }

    await connectDB();
    const userId = new mongoose.Types.ObjectId(session.userId);
    const wordLower = word.toLowerCase();

    const existing = await Flashcard.findOne({ userId, wordLower });
    if (existing) {
      let addedAny = false;
      for (const m of meanings) {
        const dup = existing.meanings.some(
          (em) => em.text.trim().toLowerCase() === m.text.toLowerCase()
        );
        if (!dup) {
          existing.meanings.push(m);
          addedAny = true;
        }
      }
      if (note && note !== existing.note) {
        existing.note = note;
        addedAny = true;
      }
      if (addedAny) {
        await existing.save();
      }
      try {
        await upsertSharedWord(word, meanings, session.username);
      } catch (e) {
        console.error('upsertSharedWord failed:', e);
      }
      return NextResponse.json({
        card: serializeCard(existing),
        merged: true,
        addedAny,
      });
    }

    const minCard = await Flashcard.findOne({ userId })
      .sort({ sortOrder: 1 })
      .select('sortOrder')
      .lean();
    const nextSortOrder = (minCard?.sortOrder ?? 1) - 1;

    const created = await Flashcard.create({
      userId,
      word,
      wordLower,
      meanings,
      learned: false,
      starred: false,
      note,
      reviewCount: 0,
      wrongCount: 0,
      sortOrder: nextSortOrder,
    });

    try {
      await upsertSharedWord(word, meanings, session.username);
    } catch (e) {
      console.error('upsertSharedWord failed:', e);
    }

    return NextResponse.json(
      { card: serializeCard(created), merged: false, addedAny: true },
      { status: 201 }
    );
  } catch (err) {
    console.error('POST /api/cards error:', err);
    return NextResponse.json({ error: 'Không thể thêm thẻ.' }, { status: 500 });
  }
}
