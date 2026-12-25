import fs from 'node:fs';
import JSZip from 'jszip';
import {
  type ClauseChange,
  type HeaderChange,
  type PositionChange,
  type TitleChange,
  Revisions,
  type RunFormat,
  appendToTitles,
  setClauseAfter,
  setHeaderTitle,
  setPositionSection,
  setSummaryStart,
} from './docx-xml.ts';
import { tr } from '../../shared/i18n.ts';

export interface TailorResult {
  header: HeaderChange | null;
  position: PositionChange;
  summary: ClauseChange | null;
  /** The summary's first words, replaced for a technical role. */
  summaryStart?: ClauseChange | null;
  summaryStartProblem?: string;
  titles: TitleChange[];
  /** Why the title rule matched nothing, when it was asked to run. */
  titlesProblem?: string;
  /** Why a needed header / summary edit could not be made (P-1: complex markup, or anchor missing). */
  headerProblem?: string;
  summaryProblem?: string;
}

/**
 * Edits a .docx in place as tracked changes: the title line, the Position section, the industry clause in
 * the summary, its first words for a technical role, and the job titles (renamed to the vacancy's position, AI suffixes). Other parts stay as they are.
 */
export async function tailorDocx(
  file: string,
  opts: {
    position: string;
    lookingFor: string | null;
    summaryClause?: { anchor: string; clause: string } | null;
    summaryStart?: { from: string; to: string };
    titles?: { heading: string; style: string; suffixes: string[]; rename?: string[]; format?: RunFormat } | null;
  },
): Promise<TailorResult> {
  const zip = await JSZip.loadAsync(fs.readFileSync(file));
  const entry = zip.file('word/document.xml');
  if (!entry) throw new Error(tr('В .docx нет word/document.xml', 'The .docx has no word/document.xml'));
  let xml = await entry.async('string');

  const rv = new Revisions(xml);
  const h = setHeaderTitle(xml, opts.position, rv);
  xml = h.xml;
  const p = setPositionSection(xml, opts.lookingFor, rv);
  xml = p.xml;
  const c = opts.summaryClause ? setClauseAfter(xml, opts.summaryClause.anchor, opts.summaryClause.clause, rv) : null;
  if (c) xml = c.xml;
  const s = opts.summaryStart ? setSummaryStart(xml, opts.summaryStart.from, opts.summaryStart.to, rv) : null;
  if (s) xml = s.xml;
  const t = opts.titles ? appendToTitles(xml, opts.titles, rv) : null;
  if (t) xml = t.xml;

  zip.file('word/document.xml', xml);
  const out = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
  fs.writeFileSync(file, out);
  return {
    header: h.change,
    position: p.change,
    summary: c?.change ?? null,
    summaryStart: s?.change,
    summaryStartProblem: s?.problem,
    titles: t?.changes ?? [],
    titlesProblem: t?.problem,
    headerProblem: h.problem,
    summaryProblem: c?.problem,
  };
}
