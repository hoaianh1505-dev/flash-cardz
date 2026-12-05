import fs from 'fs';
import path from 'path';
import dns from 'dns';
import mongoose from 'mongoose';
import { User } from '../src/models/User';
import { Flashcard } from '../src/models/Flashcard';

// Use public DNS resolvers if local Windows DNS refuses SRV lookups
dns.setServers(['8.8.8.8', '1.1.1.1']);

function loadEnvFile() {
  const envPath = path.resolve(process.cwd(), '.env.local');
  if (!fs.existsSync(envPath)) return;
  const content = fs.readFileSync(envPath, 'utf8');
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim();
    if (!process.env[key]) process.env[key] = val;
  }
}

interface OxfordCard {
  word: string;
  meanings: { text: string; type?: string; phonetic?: string }[];
  learned: boolean;
}

async function main() {
  loadEnvFile();

  const uri = process.env.MONGODB_URI;
  if (!uri) {
    throw new Error('MONGODB_URI is not defined in .env.local or environment');
  }

  const oxfordPath = path.resolve(process.cwd(), 'src/data/oxford-3000.json');
  const oxfordCards: OxfordCard[] = JSON.parse(fs.readFileSync(oxfordPath, 'utf8'));
  console.log(`Loaded ${oxfordCards.length} unique Oxford 3000 / IELTS cards.`);

  console.log('Connecting to MongoDB...');
  await mongoose.connect(uri);
  console.log('Connected to MongoDB!');

  const userArg = process.argv.find((a) => a.startsWith('--user='));
  const targetUsername = userArg ? userArg.slice('--user='.length).trim().toLowerCase() : '';

  const users = targetUsername
    ? await User.find({ usernameLower: targetUsername }).lean()
    : await User.find({}).lean();

  if (!users.length) {
    console.log('No users found to update.');
    await mongoose.disconnect();
    return;
  }

  for (const user of users) {
    const existing = await Flashcard.find({ userId: user._id })
      .select('wordLower sortOrder')
      .lean();

    const existingWords = new Set<string>();
    let maxSortOrder = 0;
    for (const doc of existing) {
      if (doc.wordLower) existingWords.add(doc.wordLower.trim().toLowerCase());
      if (typeof doc.sortOrder === 'number' && doc.sortOrder > maxSortOrder) {
        maxSortOrder = doc.sortOrder;
      }
    }

    const toInsert = oxfordCards
      .filter((c) => {
        const k = c.word.trim().toLowerCase();
        return k && !existingWords.has(k);
      })
      .map((c, idx) => ({
        userId: user._id,
        word: c.word,
        wordLower: c.word.trim().toLowerCase(),
        meanings: c.meanings.map((m) => ({
          text: m.text,
          type: m.type || '',
          phonetic: m.phonetic || '',
        })),
        learned: false,
        starred: false,
        note: '',
        sortOrder: maxSortOrder + idx + 1,
      }));

    if (toInsert.length) {
      const batchSize = 500;
      for (let i = 0; i < toInsert.length; i += batchSize) {
        await Flashcard.insertMany(toInsert.slice(i, i + batchSize), { ordered: false });
      }
    }

    console.log(
      `User "${user.username}": kept ${existing.length} existing cards untouched, added ${toInsert.length} new Oxford/IELTS cards (skipped ${oxfordCards.length - toInsert.length} duplicates). Total: ${existing.length + toInsert.length}.`
    );
  }

  await mongoose.disconnect();
  console.log('Done! Existing data was NOT modified.');
}

main().catch((err) => {
  console.error('Failed to add Oxford 3000 cards:', err);
  process.exit(1);
});
