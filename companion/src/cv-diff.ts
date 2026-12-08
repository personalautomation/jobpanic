// What was changed in a sent resume against its template. The files themselves are compared, not changes.md:
// the user also edits the copy in Word and rejects some of our changes.
import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';
import type { CvChange, CvDiff, DiffPart } from '../../shared/company.ts';
import { tr } from '../../shared/i18n.ts';
import type { ApplicationRef } from './applications.ts';
import { masterPath } from './cv.ts';
import { lineText, paragraphStyle, paragraphs } from './docx-xml.ts';

/** The template's lines (CvLine[]) when the copy was made: the template may be edited later. */
export const MASTER_LINES = 'master.json';

export interface CvLine {
  text: string;
  style?: string;
}

/** The non-empty paragraphs (without deleted text) before the Position section: that one is different for every vacancy. */
export function cvLines(xml: string): CvLine[] {
  const lines = paragraphs(xml).map((p) => ({ text: lineText(p.xml), style: paragraphStyle(p.xml) })).filter((l) => l.text);
  const position = lines.findIndex((l) => l.text === 'Position');
  return position < 0 ? lines : lines.slice(0, position);
}

export async function readCvLines(file: string): Promise<CvLine[]> {
  const entry = (await JSZip.loadAsync(fs.readFileSync(file))).file('word/document.xml');
  if (!entry) throw new Error(tr('В .docx нет word/document.xml', 'The .docx has no word/document.xml'));
  return cvLines(await entry.async('string'));
}

/** The cheapest way from `a` to `b`, as pairs of indexes: one missing = added or removed (costs 1), both = kept or changed. */
function align<T>(a: T[], b: T[], cost: (x: T, y: T) => number): [number | undefined, number | undefined][] {
  // rest[i][j]: the cost from a[i], b[j] to the ends.
  const rest = Array.from({ length: a.length + 1 }, () => new Float64Array(b.length + 1));
  const pairCost = (i: number, j: number) => cost(a[i]!, b[j]!) + rest[i + 1]![j + 1]!;
  for (let i = a.length; i >= 0; i--)
    for (let j = b.length; j >= 0; j--) {
      if (i === a.length || j === b.length) rest[i]![j] = a.length - i + (b.length - j);
      else rest[i]![j] = Math.min(pairCost(i, j), 1 + rest[i + 1]![j]!, 1 + rest[i]![j + 1]!);
    }
  const out: [number | undefined, number | undefined][] = [];
  for (let i = 0, j = 0; i < a.length || j < b.length; ) {
    if (i < a.length && j < b.length && rest[i]![j] === pairCost(i, j)) out.push([i++, j++]);
    else if (i < a.length && rest[i]![j] === 1 + rest[i + 1]![j]!) out.push([i++, undefined]);
    else out.push([undefined, j++]);
  }
  return out;
}

const wordsOf = (s: string) => new Set(s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []);

/** A changed line keeps its place even when no word is left (1.9 < removed + added), but a similar line wins. */
function lineCost(x: { text: string; words: Set<string> }, y: { text: string; words: Set<string> }): number {
  if (x.text === y.text) return 0;
  let common = 0;
  for (const w of x.words) if (y.words.has(w)) common++;
  return 1.9 * (1 - common / (x.words.size + y.words.size - common || 1)) || 0.1;
}

/** A long unchanged text: only a few words next to the changes. */
function shorten(text: string, afterChange: boolean, beforeChange: boolean): string {
  const words = text.split(/(?<=\s)(?=\S)/);
  if (words.length <= 8) return text;
  return `${afterChange ? words.slice(0, 3).join('') : ''}… ${beforeChange ? words.slice(-3).join('') : ''}`;
}

/** The changed words of a line with a few words around them. */
export function diffWords(before: string, after: string): DiffPart[] {
  const a = before.match(/[\p{L}\p{N}]+|[^\p{L}\p{N}]/gu) ?? [];
  const b = after.match(/[\p{L}\p{N}]+|[^\p{L}\p{N}]/gu) ?? [];
  // Runs of kept tokens, and between them what was removed and added.
  const runs: { same: boolean; removed: string; added: string }[] = [];
  for (const [i, j] of align(a, b, (x, y) => (x === y ? 0 : Infinity))) {
    const same = i !== undefined && j !== undefined;
    if (runs.at(-1)?.same !== same) runs.push({ same, removed: '', added: '' });
    const run = runs.at(-1)!;
    if (i !== undefined) run.removed += a[i];
    if (j !== undefined) run.added += b[j];
  }
  // Only a space or a comma kept between two changes: one change, or it cannot be read.
  const joined: typeof runs = [];
  runs.forEach((r, k) => {
    const last = joined.at(-1);
    const glue = r.same && k > 0 && k < runs.length - 1 && !/[\p{L}\p{N}]/u.test(r.added);
    if (last && !last.same && (glue || !r.same)) (last.removed += r.removed), (last.added += r.added);
    else joined.push({ ...r });
  });
  return joined
    .flatMap((r, k): DiffPart[] =>
      r.same
        ? [{ kind: 'same', text: shorten(r.added, k > 0, k < joined.length - 1) }]
        : [{ kind: 'removed', text: r.removed }, { kind: 'added', text: r.added }],
    )
    .filter((p) => p.text);
}

/** Where a line is: the employer (the line after the job title) of its job, else the section; what is before the first section is the header. */
function whereOf(lines: CvLine[], at: number): string {
  for (let k = at; k > 0; k--) {
    const { style, text } = lines[k]!;
    if (style === 'Heading2') return lines[k + 1] && !lines[k + 1]!.style?.startsWith('Heading') ? lines[k + 1]!.text : text;
    if (style === 'Heading1') return text;
  }
  return tr('Заголовок', 'Header');
}

export function cvChanges(master: CvLine[], copy: CvLine[]): CvChange[] {
  const line = ({ text }: CvLine) => ({ text, words: wordsOf(text) });
  const a = master.map(line);
  const b = copy.map(line);
  return align(a, b, lineCost).flatMap(([i, j]): CvChange[] => {
    const before = i === undefined ? '' : a[i]!.text;
    const after = j === undefined ? '' : b[j]!.text;
    return before === after ? [] : [{ where: j === undefined ? whereOf(master, i!) : whereOf(copy, j), parts: diffWords(before, after) }];
  });
}

/** Never throws: a resume that cannot be compared must not take the analysis with it. */
export async function sentCvDiff({ folder, app }: ApplicationRef, masterCvDir: string): Promise<CvDiff | { problem: string }> {
  try {
    if (!app.cvFile) return { problem: tr('резюме готовили не через JobPanic', 'the resume was not prepared with JobPanic') };
    const file = path.join(folder, app.cvFile);
    if (!fs.existsSync(file)) return { problem: tr(`в папке отклика нет ${app.cvFile}`, `${app.cvFile} is not in the application folder`) };
    const master = app.masterFile ?? app.cvFile;
    const saved = path.join(folder, MASTER_LINES);
    if (fs.existsSync(saved)) {
      const lines: CvLine[] = JSON.parse(fs.readFileSync(saved, 'utf8'));
      return { master, changes: cvChanges(lines, await readCvLines(file)), masterChanged: false };
    }
    // A copy made before its template's lines were kept: today's template, if it is still the one.
    const current = masterPath(masterCvDir, master);
    if (!current) return { problem: tr(`нет шаблона ${master}, сравнить не с чем`, `the template ${master} is gone, nothing to compare with`) };
    const changesMd = path.join(folder, 'changes.md'); // written together with the copy
    const madeAt = fs.existsSync(changesMd) ? fs.statSync(changesMd).mtimeMs : Date.parse(app.createdAt);
    return { master, changes: cvChanges(await readCvLines(current), await readCvLines(file)), masterChanged: fs.statSync(current).mtimeMs > madeAt };
  } catch (e) {
    console.warn(`resume in ${path.basename(folder)} not compared:`, e);
    return { problem: tr('сравнить с шаблоном не удалось, причина в журнале companion', 'could not be compared with the template; the reason is in the companion’s journal') };
  }
}
