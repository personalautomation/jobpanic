// The phrases of the analysis marked in the vacancy's text (the user's decision, 2026-12-02): red what speaks against it
// (a filter failed, a red flag), green what speaks for it (a filter passed, a strength found, why it is mine).
import type { AnalysisResult, Answer, QuestionId } from '../../shared/analysis.ts';
import { allAnswers } from '../../shared/analysis.ts';
import { config, filterOf, payIds } from '../../shared/config.ts';

export type Tone = 'good' | 'bad';
export interface Piece { text: string; tone?: Tone }

/**
 * good / bad / neither, by question: a "no" of a strength only says it is missing, the resume's is a choice; a filter's
 * warning said "yes" is a red flag; the pay's other hidden answers say nothing of their own.
 */
function toneOf(id: QuestionId, a: Answer): Tone | undefined {
  const c = config();
  if (id === c.redFlags.id) return 'bad';
  if (filterOf(id)) return a.answer === 'yes' ? 'good' : 'bad';
  if (c.filters.some((f) => f.warning?.id === id)) return a.answer === 'yes' ? 'bad' : undefined;
  if (id === c.templateQuestion.id || c.filters.some((f) => f.pay && Object.values(payIds(f.id)).includes(id))) return undefined;
  return a.answer === 'yes' ? 'good' : undefined;
}

/** Each quote with its tone; one said both ways counts as bad. Cut quotes ("…") are matched part by part. */
export function quotesOf(r: AnalysisResult): { quote: string; tone: Tone }[] {
  const answers = allAnswers(r);
  const tones = new Map<string, Tone>();
  for (const [id, a] of answers) {
    const tone = toneOf(id, a);
    if (!tone) continue;
    for (const part of a.quotes.flatMap((q) => q.split(/…|\.\.\./)).map((q) => q.trim().replace(/^[«"“']+|[»"”']+$/g, '').trim()))
      if (part.length >= 8 && tones.get(part) !== 'bad') tones.set(part, tone);
  }
  return [...tones].map(([quote, tone]) => ({ quote, tone }));
}

/** The text cut into pieces, the quotes found in it marked; case and spaces do not matter, red wins where two overlap. */
export function highlight(text: string, quotes: { quote: string; tone: Tone }[]): Piece[] {
  const marks: Tone[] = Array(text.length);
  for (const { quote, tone } of [...quotes].sort((a, b) => Number(a.tone === 'bad') - Number(b.tone === 'bad'))) {
    const re = new RegExp(quote.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+'), 'gi');
    for (const m of text.matchAll(re)) for (let i = m.index; i < m.index + m[0].length; i++) marks[i] = tone;
  }
  const pieces: Piece[] = [];
  for (let i = 0; i < text.length; ) {
    let j = i;
    while (j < text.length && marks[j] === marks[i]) j++;
    pieces.push({ text: text.slice(i, j), ...(marks[i] && { tone: marks[i] }) });
    i = j;
  }
  return pieces;
}
