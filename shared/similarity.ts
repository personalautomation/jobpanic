// Text similarity shared by the companion (repeat detection) and the extension (source verification).

/** The words of the text: lower case, accents split off and dropped with the punctuation. */
const wordsOf = (text: string): string[] => text.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(' ').filter(Boolean);

/** Lower case, the accents of Latin letters dropped: "gestao" finds "Gestão" (й and ё stay; ł, ß and the like do not come apart). */
const folded = (text: string): string => text.toLowerCase().normalize('NFKD').replace(/(\p{Script=Latin})\p{M}+/gu, '$1').normalize('NFC');

/** Every word of the query is somewhere in the texts (the searches of the dashboard, its audit, "Same as…" and the Telegram chat picker); an empty query fits all. */
export const hasWords = (query: string, ...texts: (string | undefined)[]): boolean => {
  const words = folded(query).split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const all = folded(texts.join(' '));
  return words.every((w) => all.includes(w));
};

/** Set of 3-word shingles of the normalised text. */
export function shingles(text: string): Set<string> {
  const words = wordsOf(text);
  const out = new Set<string>();
  for (let i = 0; i + 2 < words.length; i++) out.add(`${words[i]} ${words[i + 1]} ${words[i + 2]}`);
  return out;
}

/** Jaccard similarity of two texts, 0..1. */
export function similarity(a: string, b: string): number {
  return shingleSimilarity(shingles(a), shingles(b));
}

/** The same for ready sets: comparing one text with many builds its set once. */
export function shingleSimilarity(sa: Set<string>, sb: Set<string>): number {
  if (!sa.size || !sb.size) return 0;
  let common = 0;
  for (const s of sa) if (sb.has(s)) common++;
  return common / (sa.size + sb.size - common);
}

/** Overlap of title words (0..1): share of the shorter title's words found in the other one. */
export function titleSimilarity(a: string, b: string): number {
  const words = (s: string) => new Set(wordsOf(s).filter((w) => w.length > 1 && !/^\d+$/.test(w)));
  const wa = words(a);
  const wb = words(b);
  if (!wa.size || !wb.size) return 0;
  const [small, big] = wa.size <= wb.size ? [wa, wb] : [wb, wa];
  let hit = 0;
  for (const w of small) if (big.has(w)) hit++;
  return hit / small.size;
}
