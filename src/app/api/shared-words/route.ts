import { NextResponse } from 'next/server';
import { connectDB } from '@/lib/mongodb';
import { SharedWord } from '@/models/SharedWord';
import { upsertSharedWord } from '@/lib/sharedWords';
import { checkRateLimit, getClientIp, rateLimitResponse, sanitizeText } from '@/lib/security';

export const dynamic = 'force-dynamic';

/**
 * Public read-only list of shared community words (word + meanings only, NO learning status).
 */
export async function GET() {
  try {
    await connectDB();
    const docs = await SharedWord.find({})
      .sort({ createdAt: -1 })
      .select('word meanings')
      .lean();

    return NextResponse.json(
      {
        words: docs.map((d) => ({
          word: d.word,
          meanings: d.meanings.map((m) => ({
            text: m.text,
            ...(m.type ? { type: m.type } : {}),
            ...(m.phonetic ? { phonetic: m.phonetic } : {}),
          })),
        })),
      },
      {
        headers: {
          'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
        },
      }
    );
  } catch (err) {
    console.error('GET /api/shared-words error:', err);
    return NextResponse.json({ error: 'Không thể tải kho từ chung.' }, { status: 500 });
  }
}

/**
 * Contributes a word to the shared vocabulary pool (used by Guest mode).
 * Explicitly ignores any learning status (learned/starred/note) so Guest progress is never saved to DB.
 */
export async function POST(req: Request) {
  try {
    const ip = getClientIp(req);
    const rl = checkRateLimit(`shared-words:post:${ip}`, 30, 5 * 60_000);
    if (!rl.ok) {
      return rateLimitResponse(rl.retryAfterSec);
    }

    const body = await req.json();
    const word = sanitizeText(body?.word, 120);
    const rawMeanings = Array.isArray(body?.meanings) ? body.meanings.slice(0, 12) : [];
    const meanings = rawMeanings
      .map((m: { text?: unknown; type?: unknown; phonetic?: unknown }) => ({
        text: sanitizeText(m?.text, 300),
        type: sanitizeText(m?.type, 40),
        phonetic: sanitizeText(m?.phonetic, 80),
      }))
      .filter((m: { text: string }) => m.text.length > 0);

    if (!word || !meanings.length) {
      return NextResponse.json(
        { error: 'Vui lòng nhập từ và ít nhất một nghĩa.' },
        { status: 400 }
      );
    }

    await connectDB();
    await upsertSharedWord(word, meanings, 'guest');

    return NextResponse.json({ ok: true }, { status: 201 });
  } catch (err) {
    console.error('POST /api/shared-words error:', err);
    return NextResponse.json({ error: 'Không thể lưu vào kho chung.' }, { status: 500 });
  }
}
