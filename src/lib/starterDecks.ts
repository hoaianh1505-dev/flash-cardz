import defaultToeic from '@/data/default-toeic.json';
import oxford3000 from '@/data/oxford-3000.json';

export interface SeedMeaning {
  text: string;
  type?: string;
  phonetic?: string;
}

export interface SeedCardItem {
  word: string;
  meanings: SeedMeaning[];
  learned: boolean;
}

export const oxford3000Cards = oxford3000 as SeedCardItem[];
export const defaultToeicCards = defaultToeic as SeedCardItem[];

/**
 * Combines the default TOEIC starter deck and the Oxford 3000 / IELTS deck,
 * deduplicating by lowercase word while preserving TOEIC entries first.
 */
export function getCombinedStarterCards(): SeedCardItem[] {
  const seen = new Set<string>();
  const combined: SeedCardItem[] = [];

  for (const card of [...defaultToeicCards, ...oxford3000Cards]) {
    const key = card.word.trim().toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    combined.push(card);
  }

  return combined;
}
