import { SharedWord } from '@/models/SharedWord';
import { IMeaning } from '@/models/Flashcard';

/**
 * Adds a word (and merges any new meanings) into the shared vocabulary pool.
 * Only word + meanings are stored — never user learning status (learned/starred/note).
 */
export async function upsertSharedWord(
  word: string,
  meanings: IMeaning[],
  addedBy = ''
): Promise<void> {
  const cleanWord = word.trim();
  const cleanMeanings = meanings
    .map((m) => ({
      text: String(m.text ?? '').trim(),
      type: String(m.type ?? '').trim(),
      phonetic: String(m.phonetic ?? '').trim(),
    }))
    .filter((m) => m.text.length > 0);

  if (!cleanWord || !cleanMeanings.length) return;

  const wordLower = cleanWord.toLowerCase();
  const existing = await SharedWord.findOne({ wordLower });
  if (existing) {
    let changed = false;
    for (const m of cleanMeanings) {
      const dup = existing.meanings.some(
        (em) => em.text.trim().toLowerCase() === m.text.toLowerCase()
      );
      if (!dup) {
        existing.meanings.push(m);
        changed = true;
      }
    }
    if (changed) {
      await existing.save();
    }
    return;
  }

  await SharedWord.create({
    word: cleanWord,
    wordLower,
    meanings: cleanMeanings,
    addedBy: addedBy.slice(0, 48),
  });
}
