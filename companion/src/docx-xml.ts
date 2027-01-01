// Pure edits of word/document.xml (string in, string out). Formatting is kept by reusing the run
// properties (<w:rPr>) of the runs being replaced.

import { tr } from '../../shared/i18n.ts';

// Self-closing <w:p/> first, and an opening tag that does not end in "/>": otherwise an empty
// paragraph would swallow the next one up to its </w:p>.
const PARA_RE = /<w:p\b[^>]*\/>|<w:p(?:\s[^>]*[^/>]|\s*)>[\s\S]*?<\/w:p>/g;

export const escapeXml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const unescapeXml = (s: string) =>
  s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

export function paragraphText(p: string): string {
  return [...p.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g)].map((m) => unescapeXml(m[1])).join('');
}

interface Para {
  xml: string;
  start: number;
  end: number;
  text: string;
}

export function paragraphs(xml: string): Para[] {
  const body = xml.indexOf('<w:body>');
  return [...xml.matchAll(PARA_RE)]
    .filter((m) => (m.index ?? 0) > body)
    .map((m) => ({ xml: m[0], start: m.index!, end: m.index! + m[0].length, text: paragraphText(m[0]) }));
}

/** Edits are written as Word tracked changes (Review tab): the user sees what changed vs the master. */
export class Revisions {
  private id: number;
  readonly author: string;
  readonly date: string;
  /** Pass the document XML so ids start above every w:id already used (bookmarks, comments, revisions). */
  constructor(xml = '', author = 'JobPanic', date = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z')) {
    const used = [...xml.matchAll(/\bw:id="(\d+)"/g)].map((m) => Number(m[1]));
    this.id = Math.max(7000, ...used.map((n) => n + 1));
    this.author = author;
    this.date = date;
  }
  attrs(): string {
    return `w:id="${this.id++}" w:author="${escapeXml(this.author)}" w:date="${this.date}"`;
  }
}

const runXml = (rPr: string, text: string) => `<w:r>${rPr}<w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r>`;
const delRun = (rv: Revisions, rPr: string, text: string) =>
  text ? `<w:del ${rv.attrs()}><w:r>${rPr}<w:delText xml:space="preserve">${escapeXml(text)}</w:delText></w:r></w:del>` : '';
// An inserted run has no earlier formatting to record: a copied rPrChange is dropped.
const insRun = (rv: Revisions, rPr: string, text: string) =>
  text ? `<w:ins ${rv.attrs()}>${runXml(rPr.replace(/<w:rPrChange\b[\s\S]*?<\/w:rPrChange>/g, ''), text)}</w:ins>` : '';
/** Run formatting for an inserted text: bold and size override the run it continues. */
export interface RunFormat {
  bold?: boolean;
  sizePt?: number;
}

/** Applies `f` to a <w:rPr>, keeping the schema order (b, bCs after rStyle/rFonts; sz, szCs before highlight, u, lang and the rest). */
export function withFormat(rPr: string, f?: RunFormat): string {
  if (!f || (f.bold === undefined && f.sizePt === undefined)) return rPr;
  let inner = rPr.replace(/^<w:rPr>|<\/w:rPr>$/g, '');
  if (f.bold !== undefined) {
    inner = inner.replace(/<w:b(?:Cs)?\b[^>]*\/>/g, '');
    const b = f.bold ? '<w:b/><w:bCs/>' : '<w:b w:val="0"/><w:bCs w:val="0"/>';
    const lead = inner.match(/^(?:<w:rStyle\b[^>]*\/>)?(?:<w:rFonts\b[^>]*\/>)?/)![0];
    inner = lead + b + inner.slice(lead.length);
  }
  if (f.sizePt !== undefined) {
    inner = inner.replace(/<w:sz(?:Cs)?\b[^>]*\/>/g, '');
    const sz = `<w:sz w:val="${Math.round(f.sizePt * 2)}"/><w:szCs w:val="${Math.round(f.sizePt * 2)}"/>`;
    const after = inner.search(/<w:(?:highlight|u|effect|bdr|shd|fitText|vertAlign|rtl|cs|em|lang|eastAsianLayout|specVanish|oMath|rPrChange)\b/);
    inner = after < 0 ? inner + sz : inner.slice(0, after) + sz + inner.slice(after);
  }
  return `<w:rPr>${inner}</w:rPr>`;
}

const firstRPr = (p: string) => p.match(/<w:r\b[^>]*>\s*(<w:rPr>[\s\S]*?<\/w:rPr>)/)?.[1] ?? '';
/** The paragraph's own pPr, whole: a pPrChange revision inside it holds a nested <w:pPr>…</w:pPr>. */
const PPR_RE = /<w:pPr>(?:<w:pPrChange\b[\s\S]*?<\/w:pPrChange>|(?!<\/w:pPr>)[\s\S])*<\/w:pPr>/;
/**
 * The paragraph's current style, without an old one kept in a pPrChange revision. (It holds a nested
 * <w:pPr>, so it is removed before the paragraph's pPr is taken.)
 */
export const paragraphStyle = (p: string): string | undefined =>
  p
    .match(PPR_RE)?.[0]
    .replace(/<w:pPrChange\b[\s\S]*?<\/w:pPrChange>/g, '')
    .match(/<w:pStyle w:val="([^"]+)"\s*\/>/)?.[1];

/**
 * The paragraph as it is read, for showing it: tabs and line breaks are spaces, deleted and moved-away content is
 * left out. Rarer markup (a non-breaking hyphen, a deleted paragraph mark) is not read, at the user's decision: the
 * comparison is only shown. To fix only if a real resume is shown wrong, or plain text is lost.
 */
export const lineText = (p: string): string =>
  [...p.replace(PPR_RE, '').replace(/<w:(del|moveFrom)\s[\s\S]*?<\/w:\1>/g, '').matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:(?:tab|br|cr)\b[^>]*\/>/g)]
    .map((m) => unescapeXml(m[1] ?? ' '))
    .join('')
    .replace(/\s+/g, ' ')
    .trim();

/** Run content other than plain text: tabs, breaks, symbols, special hyphens, fields, pictures, notes. */
const SPECIAL_IN_RUN = /<w:(?:tab|ptab|br|cr|sym|noBreakHyphen|softHyphen|fldChar|fldSimple|instrText|drawing|pict|object|footnoteReference|endnoteReference)\b/;

/** Adds a revision mark (<w:ins/> or <w:del/>) to the paragraph mark, inside pPr/rPr. */
function markParagraphMark(p: string, kind: 'ins' | 'del', rv: Revisions): string {
  const mark = `<w:${kind} ${rv.attrs()}/>`;
  const pPr = p.match(PPR_RE)?.[0];
  if (pPr) {
    // The mark goes into the paragraph's own rPr, which comes before a pPrChange (whose inner pPr
    // cannot hold rPr); without one, a new rPr goes before pPrChange or before the outer </w:pPr>.
    const own = pPr.replace(/<w:pPrChange\b[\s\S]*?<\/w:pPrChange>/g, '');
    let next: string;
    if (/<w:rPr\/>/.test(own)) next = pPr.replace('<w:rPr/>', `<w:rPr>${mark}</w:rPr>`);
    else if (/<w:rPr>/.test(own)) next = pPr.replace('<w:rPr>', `<w:rPr>${mark}`);
    else {
      // rPr precedes sectPr and pPrChange in pPr.
      const at = [pPr.indexOf('<w:sectPr'), pPr.indexOf('<w:pPrChange'), pPr.lastIndexOf('</w:pPr>')].filter((i) => i >= 0).sort((a, b) => a - b)[0]!;
      next = `${pPr.slice(0, at)}<w:rPr>${mark}</w:rPr>${pPr.slice(at)}`;
    }
    return p.replace(pPr, next);
  }
  return p.replace(/^<w:p\b[^>]*>/, (open) => `${open}<w:pPr><w:rPr>${mark}</w:rPr></w:pPr>`);
}

/** Tracked deletion of everything in a paragraph; the mark too unless keepMark (Word keeps the last one). */
function deleteParagraph(p: string, rv: Revisions, keepMark = false): string {
  const runs = p.replace(/<w:r\b[^>]*>[\s\S]*?<\/w:r>/g, (r) =>
    `<w:del ${rv.attrs()}>${r.replace(/<w:t(\s[^>]*)?>/g, '<w:delText$1>').replace(/<\/w:t>/g, '</w:delText>')}</w:del>`,
  );
  return keepMark ? runs : markParagraphMark(runs, 'del', rv);
}

/** Common word-boundary prefix and suffix: which character range of `before` changes, and to what. */
function diffMiddle(before: string, after: string): { at: number; oldMid: string; newMid: string } {
  const a = before.split(/(\s+)/);
  const b = after.split(/(\s+)/);
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  let j = 0;
  while (j < a.length - i && j < b.length - i && a[a.length - 1 - j] === b[b.length - 1 - j]) j++;
  let at = a.slice(0, i).join('').length;
  let oldMid = a.slice(i, a.length - j).join('');
  let newMid = b.slice(i, b.length - j).join('');
  // Pure insertion or deletion inside a word token ("companies)." -> "companies), including x."):
  // trim common characters so only the added or removed part is tracked. Real word changes
  // ("Project" -> "Program") stay whole words.
  let p = 0;
  while (p < oldMid.length && p < newMid.length && oldMid[p] === newMid[p]) p++;
  let q = 0;
  while (q < oldMid.length - p && q < newMid.length - p && oldMid[oldMid.length - 1 - q] === newMid[newMid.length - 1 - q]) q++;
  if (oldMid.length - p - q === 0 || newMid.length - p - q === 0) {
    at += p;
    oldMid = oldMid.slice(p, oldMid.length - q);
    newMid = newMid.slice(p, newMid.length - q);
  }
  return { at, oldMid, newMid };
}

const RUN_RE = /<w:r\b[^>]*>[\s\S]*?<\/w:r>/g;
/**
 * A run we can split by characters: optional rPr and a single w:t, nothing else (no tabs, breaks,
 * fields). Word's <w:lastRenderedPageBreak/> is only a layout cache: it is allowed and dropped on a split.
 */
const SIMPLE_RUN =
  /^(<w:r\b[^>]*>)\s*(<w:rPr>[\s\S]*?<\/w:rPr>)?\s*(?:<w:lastRenderedPageBreak\/>\s*)?<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>\s*(?:<w:lastRenderedPageBreak\/>\s*)?<\/w:r>$/;

/**
 * Tracked replacement of a paragraph's text, edited in place: runs outside the changed words stay
 * byte-for-byte (formatting, tabs, hyperlinks, bookmarks); runs that overlap are split, the old part
 * is a tracked deletion in its own formatting, the new text a tracked insertion in that formatting.
 * Rejecting all changes gives back the original paragraph text and formatting.
 */
function replaceParagraphText(
  p: string,
  before: string,
  after: string,
  rv: Revisions,
  format?: RunFormat,
  diff = diffMiddle(before, after),
): string {
  const { at, oldMid, newMid } = diff;
  if (!oldMid && !newMid) return p;
  const end = at + oldMid.length;
  const runs = [...p.matchAll(RUN_RE)].map((m) => {
    const t = paragraphText(m[0]);
    return { xml: m[0], index: m.index!, text: t };
  });
  let pos = 0;
  let inserted = false;
  const edits: { index: number; length: number; xml: string }[] = [];
  // Formatting of the insertion: for a pure insertion the run that contains or ends at `at`
  // (the text it continues), otherwise the first run that overlaps the change.
  const starts = runs.map((_, k) => runs.slice(0, k).reduce((n, x) => n + x.text.length, 0));
  const firstOverlap = runs.find(
    (r, k) => r.text && (oldMid ? starts[k]! + r.text.length > at && starts[k]! < end : starts[k]! < at && at <= starts[k]! + r.text.length),
  ) ?? runs.find((r, k) => r.text && starts[k]! >= at);
  const insRPr = (firstOverlap?.xml.match(SIMPLE_RUN)?.[2] ?? firstOverlap?.xml.match(/<w:rPr>[\s\S]*?<\/w:rPr>/)?.[0]) ?? firstRPr(p);
  const insertion = () => {
    inserted = true;
    return insRun(rv, withFormat(insRPr, format), newMid);
  };
  for (const r of runs) {
    const s0 = pos;
    const s1 = pos + r.text.length;
    pos = s1;
    // P-1: a tab/break-only run strictly inside the replaced text would be edited around — refuse.
    if (!r.text) {
      if (oldMid && s0 > at && s0 < end && SPECIAL_IN_RUN.test(r.xml)) return p;
      continue;
    }
    // Pure insertion at a run boundary: right after the run that ends at `at`.
    if (!oldMid) {
      if (!inserted && s1 === at) {
        // P-1: a run that ends with a tab or break would put the insertion after it — not guessed.
        if (SPECIAL_IN_RUN.test(r.xml.slice(r.xml.lastIndexOf('</w:t>')))) return p;
        edits.push({ index: r.index + r.xml.length, length: 0, xml: insertion() });
      }
      else if (!inserted && s0 < at && at < s1) {
        const m = r.xml.match(SIMPLE_RUN);
        if (m) {
          const [, open, rPr = ''] = m;
          const piece = (t: string) => `${open}${rPr}<w:t xml:space="preserve">${escapeXml(t)}</w:t></w:r>`;
          edits.push({ index: r.index, length: r.xml.length, xml: piece(r.text.slice(0, at - s0)) + insertion() + piece(r.text.slice(at - s0)) });
        }
      }
      continue;
    }
    if (s1 <= at || s0 >= end) continue;
    const last = s1 >= end;
    const m = r.xml.match(SIMPLE_RUN);
    if (m) {
      const [, open, rPr = ''] = m;
      const piece = (t: string) => (t ? `${open}${rPr}<w:t xml:space="preserve">${escapeXml(t)}</w:t></w:r>` : '');
      const a0 = Math.max(0, at - s0);
      const a1 = Math.min(r.text.length, end - s0);
      const xml =
        piece(r.text.slice(0, a0)) + delRun(rv, rPr, r.text.slice(a0, a1)) + (last ? insertion() : '') + piece(r.text.slice(a1));
      edits.push({ index: r.index, length: r.xml.length, xml });
    } else {
      // P-1: the change touches a run with a tab, break or other special element — not guessed around;
      // the paragraph stays as it is and the caller reports it.
      return p;
    }
  }
  let out = p;
  for (const e of edits.sort((x, y) => y.index - x.index)) out = out.slice(0, e.index) + e.xml + out.slice(e.index + e.length);
  if (!inserted && newMid) {
    // Only an insertion at the very start goes after pPr. Any other place we could not reach (the point
    // is inside a run with tabs or breaks): leave the paragraph unchanged, callers see p returned as is.
    if (at > 0) return p;
    const head = out.match(new RegExp(`^<w:p\\b[^>]*>(?:\\s*${PPR_RE.source})?`))![0];
    out = head + insertion() + out.slice(head.length);
  }
  return out;
}

export interface ClauseChange {
  before: string;
  after: string;
}

/**
 * In the first paragraph containing `anchor`, sets the clause between the anchor and the end of its
 * sentence (", including ..." before the full stop) to `clause`, as a tracked change. An existing
 * clause (text starting with "," right after the anchor) is replaced; `clause` "" removes it.
 */
export function setClauseAfter(
  xml: string,
  anchor: string,
  clause: string,
  rv = new Revisions(),
): { xml: string; change: ClauseChange | null; problem?: string } {
  const p = paragraphs(xml).find((x) => x.text.includes(anchor));
  if (!p) return { xml, change: null, problem: tr(`хвост «${clause}» не вставлен в summary: в резюме нет текста «${anchor}»`, `clause “${clause}” not inserted in the summary: the resume has no text “${anchor}”`) };
  const cut = p.text.indexOf(anchor) + anchor.length;
  const rest = p.text.slice(cut);
  const existing = rest.startsWith(',') ? rest.slice(0, Math.max(0, rest.search(/[.;](\s|$)/))) : '';
  if (existing === clause) return { xml, change: null };
  const after = p.text.slice(0, cut) + clause + rest.slice(existing.length);
  const edited = replaceParagraphText(p.xml, p.text, after, rv);
  if (edited === p.xml)
    return { xml, change: null, problem: tr(`хвост «${clause}» не вставлен в summary: после «${anchor}» в том же фрагменте табуляция или перенос`, `clause “${clause}” not inserted in the summary: a tab or line break follows “${anchor}” in the same run`) };
  return { xml: splice(xml, p.start, p.end, edited), change: { before: existing, after: clause } };
}

/** The paragraph that starts with `from` starts with `to` instead, as a tracked change. */
export function setSummaryStart(xml: string, from: string, to: string, rv = new Revisions()): { xml: string; change: ClauseChange | null; problem?: string } {
  const p = paragraphs(xml).find((x) => x.text.startsWith(from));
  if (!p) return { xml, change: null, problem: tr(`в резюме нет абзаца, который начинается с «${from}»`, `the resume has no paragraph that starts with “${from}”`) };
  const edited = replaceParagraphText(p.xml, p.text, to + p.text.slice(from.length), rv);
  if (edited === p.xml) return { xml, change: null, problem: tr(`«${from}» не заменено: внутри табуляция или перенос`, `“${from}” not replaced: a tab or line break is inside`) };
  return { xml: splice(xml, p.start, p.end, edited), change: { before: from, after: to } };
}

const IS_BOLD = /<w:b(?:\s+w:val="(?:1|true|on)")?\s*\/>/;

/**
 * Makes each phrase bold where it first stands plain in the resume, as a tracked change of formatting: no letter changes, and
 * rejecting it gives the master's look back. `done`: made bold; `missing`: not in the resume as written, or in markup not
 * touched (a tab inside, text inserted by another edit). One already bold is neither. In the order given, until `max` are made bold.
 * A phrase copied by the model may have another hyphen, quote, space (two read as one) or case than the resume's.
 */
export function boldPhrases(xml: string, phrases: string[], rv = new Revisions(), max = Infinity): { xml: string; done: string[]; missing: string[] } {
  const done: string[] = [];
  const missing: string[] = [];
  for (const phrase of new Set(phrases)) {
    if (done.length >= max) break;
    // Whole words only: "ML" is not in "HTML".
    const word = plainChars(phrase).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ +/g, ' +');
    const like = new RegExp(`${/^[\p{L}\p{N}]/u.test(phrase) ? '(?<![\\p{L}\\p{N}])' : ''}${word}${/[\p{L}\p{N}]$/u.test(phrase) ? '(?![\\p{L}\\p{N}])' : ''}`, 'gu');
    // The first place where it can be made bold: the header, bold itself, or text inserted by another edit may hold it too.
    let isBold = false;
    let made = false;
    for (const { p, m } of paragraphs(xml).flatMap((p) => [...plainChars(p.text).matchAll(like)].map((m) => ({ p, m })))) {
      const edited = boldIn(p, m.index, m.index + m[0].length, rv);
      if (edited === p.xml) isBold = true;
      else if (edited) {
        xml = splice(xml, p.start, p.end, edited);
        made = true;
        break;
      }
    }
    if (made) done.push(phrase);
    else if (!isBold) missing.push(phrase);
  }
  return { xml, done, missing };
}

/** Character for character, so that a place in it is the same place in the text. */
const plainChars = (s: string) =>
  s.replace(/[\u2010-\u2015]/g, '-').replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/\s/g, ' ').replace(/[A-Z]/g, (c) => c.toLowerCase());

/** The paragraph with the text from `at` to `end` bold; itself when it is so already; null when a run of it cannot be split. */
function boldIn(p: Para, at: number, end: number, rv: Revisions): string | null {
  const inserted = [...p.xml.matchAll(/<w:ins\b[^>]*[^/]>[\s\S]*?<\/w:ins>/g)].map((m) => [m.index, m.index + m[0].length] as const);
  const edits: { index: number; length: number; xml: string }[] = [];
  let pos = 0;
  for (const m of p.xml.matchAll(RUN_RE)) {
    const text = paragraphText(m[0]);
    const from = pos;
    pos += text.length;
    if (pos <= at || from >= end || !text) {
      if (!text && from > at && from < end && SPECIAL_IN_RUN.test(m[0])) return null;
      continue;
    }
    const s = m[0].match(SIMPLE_RUN);
    // Bold by an earlier phrase it overlaps, too.
    if (s && IS_BOLD.test((s[2] ?? '').replace(/<w:rPrChange\b[\s\S]*?<\/w:rPrChange>/g, ''))) continue;
    if (!s || s[2]?.includes('<w:rPrChange') || inserted.some(([a, b]) => m.index >= a && m.index < b)) return null;
    const [, open, rPr = ''] = s;
    const piece = (pr: string, t: string) => (t ? `${open}${pr}<w:t xml:space="preserve">${escapeXml(t)}</w:t></w:r>` : '');
    const a = Math.max(0, at - from);
    const b = Math.min(text.length, end - from);
    const bold = withFormat(rPr, { bold: true }).replace(/<\/w:rPr>$/, `<w:rPrChange ${rv.attrs()}>${rPr || '<w:rPr/>'}</w:rPrChange></w:rPr>`);
    edits.push({ index: m.index, length: m[0].length, xml: piece(rPr, text.slice(0, a)) + piece(bold, text.slice(a, b)) + piece(rPr, text.slice(b)) });
  }
  return edits.reverse().reduce((out, e) => splice(out, e.index, e.index + e.length, e.xml), p.xml);
}

export interface TitleChange {
  index: number;
  /** The title before the edit. */
  title: string;
  /** The new name from the vacancy, when the title was renamed. */
  renamed?: string;
  /** The AI suffix appended, when there was one. */
  suffix?: string;
}

/**
 * Edits the job titles of the experience section — the i-th paragraph with style `style` after the
 * paragraph whose text is `heading` (matched by structure, not by text): renames it to rename[i] and
 * appends suffixes[i]. Both are minimal tracked changes; a suffix the title already ends with is skipped.
 */
export function appendToTitles(
  xml: string,
  opts: { heading: string; style: string; suffixes: string[]; rename?: string[]; format?: RunFormat },
  rv = new Revisions(),
): { xml: string; changes: TitleChange[]; problem?: string } {
  const ps = paragraphs(xml);
  const h = ps.findIndex((p) => p.text.trim() === opts.heading);
  if (h < 0) return { xml, changes: [], problem: tr(`не найден заголовок раздела «${opts.heading}»`, `section heading “${opts.heading}” not found`) };
  const styleOf = (p: Para) => paragraphStyle(p.xml);
  const levelOf = (st?: string) => Number(st?.match(/^Heading(\d)$/i)?.[1] ?? 0);
  // The section ends at the next higher-level heading than the job titles (Heading1 for Heading2
  // titles, e.g. Education), or at the next paragraph styled like "Experience" itself when that is a
  // distinct, non-default style. A heading that is only bold Normal text cannot be told apart.
  const titleLevel = levelOf(opts.style);
  const sectionStyle = styleOf(ps[h]!);
  if (sectionStyle === opts.style)
    return { xml, changes: [], problem: tr(`заголовок «${opts.heading}» оформлен тем же стилем ${opts.style}, что и позиции: конец раздела не определить`, `heading “${opts.heading}” has the same style ${opts.style} as the job titles: the section end cannot be found`) };
  const ownStyle = sectionStyle && !/^normal$/i.test(sectionStyle) ? sectionStyle : undefined;
  const end = ps.findIndex((p, k) => {
    if (k <= h) return false;
    const st = styleOf(p);
    return (titleLevel > 0 && levelOf(st) > 0 && levelOf(st) < titleLevel) || (!!ownStyle && st === ownStyle);
  });
  const section = ps.slice(h + 1, end < 0 ? undefined : end);
  const rename = opts.rename ?? [];
  const wanted = Math.max(opts.suffixes.length, rename.length);
  const titles = section.filter((p) => styleOf(p) === opts.style && p.text.trim()).slice(0, wanted);
  if (!titles.length) return { xml, changes: [], problem: tr(`в разделе «${opts.heading}» нет названий позиций со стилем ${opts.style}`, `section “${opts.heading}” has no job titles in style ${opts.style}`) };
  const problems: string[] = [];
  if (titles.length < wanted)
    problems.push(tr(`в разделе «${opts.heading}» найдено позиций: ${titles.length} из ${wanted}, остальные не изменены`, `section “${opts.heading}” has ${titles.length} of ${wanted} job titles, the rest are unchanged`));
  const changes: TitleChange[] = [];
  let out = xml;
  // From the end so earlier offsets stay valid.
  for (let i = titles.length - 1; i >= 0; i--) {
    const t = titles[i]!;
    const base = t.text.replace(/\s+$/, '');
    const suffix = opts.suffixes[i] && !base.endsWith(opts.suffixes[i]!.trim()) ? opts.suffixes[i] : undefined;
    // The old name: the title without a suffix already there (a master that has one keeps it).
    const name = opts.suffixes[i] && !suffix ? base.slice(0, base.length - opts.suffixes[i]!.trim().length) : base;
    const renamed = rename[i] && rename[i] !== name.trim() ? rename[i] : undefined;
    if (!suffix && !renamed) continue;
    // P-1 (sreview policy): a title with a tab, break or any other special element in its runs is
    // not edited — no guessing where the title ends; the reason goes to changes.md.
    if (SPECIAL_IN_RUN.test(t.xml.replace(PPR_RE, ''))) {
      problems.push(tr(`в названии позиции ${i + 1} («${t.text.trim()}») есть табуляция, перенос или спецсимвол, оно не изменено`, `job title ${i + 1} (“${t.text.trim()}”) has a tab, line break or special character; left unchanged`));
      continue;
    }
    let edited = t.xml;
    const change: TitleChange = { index: i + 1, title: name.trim() };
    // The suffix first, at the end of the original runs; the rename then edits only those runs, so the
    // two insertions never nest. Insertion point and range are given: a word diff could move them
    // ("AI Lead" + ", AI Laboratory Lead"). replaceParagraphText returns the paragraph unchanged on failure.
    if (suffix) {
      const next = replaceParagraphText(edited, t.text, base + suffix + t.text.slice(base.length), rv, opts.format, {
        at: base.length,
        oldMid: '',
        newMid: suffix,
      });
      if (next === edited) problems.push(tr(`к позиции ${i + 1} («${base}») не удалось дописать хвост`, `could not add the suffix to job title ${i + 1} (“${base}”)`));
      else (edited = next), (change.suffix = suffix);
    }
    if (renamed) {
      const now = paragraphText(edited);
      const lead = name.length - name.trimStart().length;
      const d = diffMiddle(name.trim(), renamed);
      const next = replaceParagraphText(edited, now, now.slice(0, lead) + renamed + now.slice(name.length), rv, undefined, { ...d, at: d.at + lead });
      if (next === edited) problems.push(tr(`позицию ${i + 1} («${name.trim()}») не удалось переименовать`, `could not rename job title ${i + 1} (“${name.trim()}”)`));
      else (edited = next), (change.renamed = renamed);
    }
    if (edited === t.xml) continue;
    out = splice(out, t.start, t.end, edited);
    changes.unshift(change);
  }
  return { xml: out, changes, problem: problems.length ? problems.join('; ') : undefined };
}

function splice(xml: string, start: number, end: number, insert: string): string {
  return xml.slice(0, start) + insert + xml.slice(end);
}

export interface HeaderChange {
  before: string;
  after: string;
}

/** The title line "Name | Role" among the first paragraphs: the role part becomes `position`. */
export function setHeaderTitle(
  xml: string,
  position: string,
  rv = new Revisions(),
): { xml: string; change: HeaderChange | null; problem?: string } {
  const p = paragraphs(xml)
    .slice(0, 5)
    .find((x) => x.text.includes('|'));
  if (!p) return { xml, change: null };
  if (!position.trim()) return { xml, change: null, problem: tr('в вакансии нет названия должности, пригодного для заголовка', 'the vacancy has no position name fit for the header') };
  // Only the part after "|" changes; the name part stays exactly as it is (runs, formatting, tabs).
  const after = `${p.text.slice(0, p.text.indexOf('|') + 1)} ${position}`;
  if (after === p.text.replace(/\s+$/, '')) return { xml, change: null };
  const edited = replaceParagraphText(p.xml, p.text, after, rv);
  if (edited === p.xml) return { xml, change: null, problem: tr(`заголовок «${p.text.trim()}» не изменён: место правки внутри фрагмента с табуляцией или переносом`, `header “${p.text.trim()}” unchanged: the edit falls inside a run with a tab or line break`) };
  return { xml: splice(xml, p.start, p.end, edited), change: { before: p.text.trim(), after } };
}

// The section heading: a bold paragraph at 20 pt (no heading style), then plain text.
const HEADING_RPR = '<w:rPr><w:b/><w:bCs/><w:sz w:val="40"/><w:szCs w:val="40"/></w:rPr>';
const insertedParagraph = (rv: Revisions, rPr: string, text: string) =>
  `<w:p><w:pPr><w:rPr><w:ins ${rv.attrs()}/>${rPr.replace(/^<w:rPr>|<\/w:rPr>$/g, '')}</w:rPr></w:pPr>${insRun(rv, rPr, text)}</w:p>`;

export type PositionChange = 'added' | 'updated' | 'removed' | 'none';

/**
 * Sets the "Position" section at the end of the document to `text`, or removes it when `text` is
 * null (so an old section left in the master for another vacancy never goes out). Tracked changes.
 */
export function setPositionSection(
  xml: string,
  text: string | null,
  rv = new Revisions(),
): { xml: string; change: PositionChange } {
  const ps = paragraphs(xml);
  const i = ps.findIndex((p) => p.text.trim() === 'Position');
  if (i >= 0) {
    const body = ps.slice(i + 1).filter((p) => p.text.trim());
    const isLast = (p: Para) => p === ps[ps.length - 1];
    if (text === null) {
      const section = [ps[i], ...body];
      let out = xml;
      for (const p of [...section].reverse()) out = splice(out, p.start, p.end, deleteParagraph(p.xml, rv, isLast(p)));
      return { xml: out, change: 'removed' };
    }
    if (body.length) {
      let out = xml;
      for (const p of body.slice(1).reverse()) out = splice(out, p.start, p.end, deleteParagraph(p.xml, rv, isLast(p)));
      if (body.length === 1 && body[0].text === text) return { xml, change: 'none' };
      let first = replaceParagraphText(body[0].xml, body[0].text, text, rv);
      // A pinpoint edit was impossible (tabs/breaks): delete the old text whole and insert the new one.
      if (first === body[0].xml && body[0].text !== text)
        first = deleteParagraph(body[0].xml, rv, true).replace(/<\/w:p>$/, `${insRun(rv, firstRPr(body[0].xml), text)}</w:p>`);
      out = splice(out, body[0].start, body[0].end, first);
      return { xml: out, change: 'updated' };
    }
    return { xml: splice(xml, ps[i].end, ps[i].end, insertedParagraph(rv, '', text)), change: 'updated' };
  }
  if (text === null) return { xml, change: 'none' };
  const sect = xml.lastIndexOf('<w:sectPr');
  const at = sect > xml.lastIndexOf('</w:p>') ? sect : xml.lastIndexOf('</w:body>');
  const added = insertedParagraph(rv, HEADING_RPR, 'Position') + insertedParagraph(rv, '', text);
  return { xml: splice(xml, at, at, added), change: 'added' };
}

/**
 * The position as plain text for the resume header (P-1 in spirit: nothing special goes into the
 * resume): no tabs, line breaks, control characters, emoji or symbols, no "|" (it separates name and
 * role in the header; it and a long dash between words become " - "), no quotes or brackets; letters, digits and the punctuation of job titles stay
 * ("C# Developer", "R&D Lead (AI)", "Front-end / Mobile").
 */
export function plainTitle(title: string): string {
  let t = title.normalize('NFC').replace(/\s+[–—|]\s+/g, ' - ').replace(/[^\p{L}\p{M}\p{N} \-&/,.()+#':’]/gu, ' ');
  // Brackets emptied by the removal go, also nested ones; no space just inside a bracket.
  for (let prev = ''; prev !== t; ) (prev = t), (t = t.replace(/\(\s*\)/g, ' '));
  t = t.replace(/\s+/g, ' ').replace(/\(\s+/g, '(').replace(/\s+\)/g, ')');
  // Edges: only separators; "." and "+" belong to names (.NET, C++, Jr.).
  t = t.replace(/^[\s\-/,:]+|[\s\-/,:]+$/g, '');
  // Nothing but punctuation left ("&", "."): no title.
  return /[\p{L}\p{N}]/u.test(t) ? t : '';
}

const ROLE_WORD = /^(?:manager|lead|leader|director|head|vp|president|chief|officer|c[teiop]o|owner|master|coach|coordinator|co-ordinator|consultant|specialist|analyst|architect|engineer|developer|advisor|expert|partner|facilitator|administrator|pm)s?$/i;
const LEVEL = /^(?:senior|sr\.?|junior|principal|staff|associate|group|global|regional|interim|deputy|vice|managing|executive|[ivx]+|\d)$/i;
const roleWord = (w: string) => w.split('/').some((x) => ROLE_WORD.test(x));

/**
 * The position as its standard name, for the resume header (the user's decision, 2026-12-24): the team, the product or the
 * domain after the role goes ("Engineering Manager, Error Tracking", "Project Manager (SaaS)", "Senior Project Manager ERP Data
 * Transformation"); "Head of …" and "Director of …" keep what they lead. A role with nothing before it takes its area
 * from after the comma or the dash ("Senior Manager, Software Engineering" -> "Senior Software Engineering Manager",
 * "Director, Applied AI" -> "Director of Applied AI"). Where it cannot tell (no role word in the first part, not in Latin letters) the position stays as it is.
 */
export function standardTitle(position: string): string {
  const parts = position.replace(/\([^()]*\)/g, ' ').split(/\s+-\s+|[,:]\s+/).map((p) => p.trim().split(/\s+/).filter(Boolean)).filter((p) => p.length);
  const words = parts[0] ?? [];
  const first = words.findIndex(roleWord);
  if (first < 0 || /\p{Script=Cyrillic}/u.test(position)) return position;
  const levels = words.slice(0, first);
  if (words.every((w, i) => i === first || LEVEL.test(w)) && /^(?:manager|lead|director|head|vp|president)$/i.test(words[first]!)) {
    const area = parts[1];
    if (!area || area.some(roleWord)) return position;
    const role = words[first]!;
    if (!/^(?:manager|lead)$/i.test(role)) return [...levels, role, 'of', ...area].join(' ');
    if (/^management$/i.test(area.at(-1)!)) area.pop(); // "Manager, Program Management"
    return [...levels, ...area, role].join(' ').replace(/\b(Program|Project|Product)s(?= (?:Manager|Lead)$)/i, '$1');
  }
  // "Head of X", "Chief of Staff", "Director Engineering": what follows is the role itself.
  if (/^of$/i.test(words[first + 1] ?? '') || levels.every((w) => LEVEL.test(w))) return words.join(' ');
  const end = words.findIndex((w, i) => i > first && /^(?:with|for|at|in)$/i.test(w));
  const kept = end < 0 ? words : words.slice(0, end);
  // A role word further on may be the team's ("Product Manager Developer Experience"): it counts only as the last word.
  return (roleWord(kept.at(-1)!) ? kept : kept.slice(0, first + 1)).join(' ');
}

/** Job title without codes, IDs, gender markers or locations; fallback when the model gave none. */
export function cleanPositionTitle(title: string): string {
  return title
    .replace(/\((?:m|f|w|d|x|h|all|div)(?:\s*\/\s*(?:m|f|w|d|x|h|all|div))+\)/gi, '')
    .replace(/\b(?:ID|Req(?:uisition)?|Job|JR|REQ|R)\s*[#:-]?\s*\d{3,}\b/gi, '')
    .replace(/[#(]\s*\d{3,}\s*\)?/g, '')
    .replace(/\(\s*\)/g, '')
    .replace(/\s+[-–—|]\s+(?:remote|hybrid|on-?site|lisbon|lisboa|portugal|europe|emea)\b.*$/i, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/[\s,–—-]+$/, '')
    .trim();
}
