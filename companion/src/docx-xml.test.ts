import { describe, expect, it } from 'vitest';
import { appendToTitles, boldPhrases, withFormat, cleanPositionTitle, plainTitle, standardTitle, paragraphText, setClauseAfter, setHeaderTitle, setPositionSection, setSummaryStart } from './docx-xml.ts';

const run = (t: string, rPr = '<w:rPr><w:b/><w:sz w:val="26"/></w:rPr>') => `<w:r>${rPr}<w:t xml:space="preserve">${t}</w:t></w:r>`;
const doc = (paras: string) =>
  `<w:document><w:body>${paras}<w:sectPr><w:pgSz w:w="11909"/></w:sectPr></w:body></w:document>`;
const header = `<w:p w14:paraId="1"><w:pPr><w:spacing w:after="32"/></w:pPr>${run('Alex Doe | ')}${run('Head of PMO')}</w:p>`;
const summary = `<w:p>${run('Summary')}</w:p>`;
const paras = (xml: string) => [...xml.matchAll(/<w:p\b[\s\S]*?<\/w:p>/g)].map((m) => m[0]);
/** Text as Word shows it with all tracked changes accepted. */
const accepted = (xml: string) =>
  paras(xml.replace(/<w:del\b[^/>]*>[\s\S]*?<\/w:del>/g, '')).map(paragraphText).filter(Boolean);
/** Text with all tracked changes rejected: must equal the master. */
const rejected = (xml: string) =>
  paras(xml.replace(/<w:ins\b[^/>]*>[\s\S]*?<\/w:ins>/g, '').replace(/<w:delText/g, '<w:t').replace(/<\/w:delText>/g, '</w:t>'))
    .map(paragraphText)
    .filter(Boolean);
const texts = accepted;

describe('setHeaderTitle', () => {
  it('replaces the role after | and keeps formatting', () => {
    const { xml, change } = setHeaderTitle(doc(header + summary), 'Technical Program Manager');
    expect(texts(xml)[0]).toBe('Alex Doe | Technical Program Manager');
    expect(xml).toContain('<w:pPr><w:spacing w:after="32"/></w:pPr>');
    expect(xml).toContain('<w:rPr><w:b/><w:sz w:val="26"/></w:rPr>');
    expect(change).toEqual({ before: 'Alex Doe | Head of PMO', after: 'Alex Doe | Technical Program Manager' });
  });
  it('is a tracked change: only the changed words are deleted and inserted', () => {
    const { xml } = setHeaderTitle(doc(header + summary), 'Head of Delivery');
    expect(rejected(xml)).toEqual(['Alex Doe | Head of PMO', 'Summary']);
    expect(xml).toMatch(/<w:del [^>]*w:author="JobPanic"[^>]*><w:r>.*?<w:delText xml:space="preserve">PMO<\/w:delText>/);
    expect(xml).toMatch(/<w:ins [^>]*><w:r>.*?<w:t xml:space="preserve">Delivery<\/w:t>/);
  });
  it('escapes XML', () => {
    expect(setHeaderTitle(doc(header), 'R&D PM').xml).toContain('R&amp;D PM');
  });
});

describe('mixed formatting and empty paragraphs', () => {
  const mixed =
    '<w:p><w:pPr><w:jc w:val="left"/></w:pPr>' +
    '<w:r><w:rPr><w:b/></w:rPr><w:t>Alex Doe</w:t></w:r>' +
    '<w:r><w:tab/></w:r>' +
    '<w:hyperlink r:id="rId1"><w:r><w:rPr><w:i/></w:rPr><w:t xml:space="preserve">| Senior </w:t></w:r></w:hyperlink>' +
    '<w:r><w:rPr><w:u/></w:rPr><w:t>Project Manager</w:t></w:r></w:p>';
  it('keeps the name run, the tab and the hyperlink; only changed words are tracked', () => {
    const { xml } = setHeaderTitle(doc(mixed + summary), 'Technical Program Manager');
    expect(accepted(xml)[0]).toBe('Alex Doe| Technical Program Manager');
    expect(rejected(xml)[0]).toBe('Alex Doe| Senior Project Manager');
    expect(xml).toContain('<w:r><w:rPr><w:b/></w:rPr><w:t>Alex Doe</w:t></w:r><w:r><w:tab/></w:r><w:hyperlink r:id="rId1">');
    expect(xml).toMatch(/<w:del [^>]*><w:r><w:rPr><w:i\/><\/w:rPr><w:delText xml:space="preserve">Senior <\/w:delText>/);
    expect(xml).toMatch(/<w:del [^>]*><w:r><w:rPr><w:u\/><\/w:rPr><w:delText xml:space="preserve">Project<\/w:delText>/);
    expect(xml).toContain('<w:pPr><w:jc w:val="left"/></w:pPr>');
  });
  it('an empty self-closing paragraph does not swallow the next one', () => {
    const { xml } = setHeaderTitle(doc('<w:p/>' + header + summary), 'Head of Delivery');
    expect(xml.startsWith('<w:document><w:body><w:p/><w:p w14:paraId="1">')).toBe(true);
    expect((xml.match(/<w:p[ >]/g) ?? []).length).toBe((xml.match(/<\/w:p>/g) ?? []).length);
    expect(rejected(xml)).toEqual(['Alex Doe | Head of PMO', 'Summary']);
  });
});

describe('setClauseAfter (summary by industry)', () => {
  const std = `<w:p>${run('Additionally, I am an expert in delivering ')}${run('Data Warehouse, AI (already led programs in several companies).')}</w:p>`;
  const pmo = `<w:p>${run('an expert in delivering Business Analytics, AI, Big Data, Data Warehouse. Founder of SClaude methodology.')}</w:p>`;
  it('is one pinpoint insertion before the full stop, nothing deleted', () => {
    const { xml, change } = setClauseAfter(doc(header + std), 'in several companies)', ', including fintech, crypto and banking');
    expect(change).toEqual({ before: '', after: ', including fintech, crypto and banking' });
    expect(xml).not.toContain('<w:del ');
    expect((xml.match(/<w:ins /g) ?? []).length).toBe(1);
    expect(xml).toMatch(/<w:ins [^>]*><w:r>.*?<w:t xml:space="preserve">, including fintech, crypto and banking<\/w:t><\/w:r><\/w:ins>/);
    expect(accepted(xml)[1]).toBe('Additionally, I am an expert in delivering Data Warehouse, AI (already led programs in several companies), including fintech, crypto and banking.');
    expect(rejected(xml)[1]).toBe('Additionally, I am an expert in delivering Data Warehouse, AI (already led programs in several companies).');
  });
  it('works in the middle of a sentence run (PMO: after "Data Warehouse")', () => {
    const { xml } = setClauseAfter(doc(pmo), 'Data Warehouse', ', mostly in regulated areas (banking, pharma)');
    expect(xml).not.toContain('<w:del ');
    expect(accepted(xml)[0]).toBe('an expert in delivering Business Analytics, AI, Big Data, Data Warehouse, mostly in regulated areas (banking, pharma). Founder of SClaude methodology.');
  });
  it('replaces an existing clause and leaves the same clause alone', () => {
    const had = doc(`<w:p>${run('Big Data, Data Warehouse, including fintech, crypto and banking. Founder.')}</w:p>`);
    expect(setClauseAfter(had, 'Data Warehouse', ', including fintech, crypto and banking').change).toBeNull();
    const { xml } = setClauseAfter(had, 'Data Warehouse', ', mostly in regulated areas (fintech, banking)');
    expect(accepted(xml)[0]).toBe('Big Data, Data Warehouse, mostly in regulated areas (fintech, banking). Founder.');
    expect(rejected(xml)[0]).toBe('Big Data, Data Warehouse, including fintech, crypto and banking. Founder.');
  });
});

describe('setSummaryStart (a technical role)', () => {
  const master = 'Director, Head of PMO and Manager with over 15 years, Data Warehouse. Founder.';
  it('replaces the first words, also beside the industry clause; rejecting gives the master back', () => {
    const clause = setClauseAfter(doc(header + `<w:p>${run(master)}</w:p>`), 'Data Warehouse', ', including banking').xml;
    const { xml, change } = setSummaryStart(clause, 'Director, Head of PMO and Manager', 'Manager with technical background');
    expect(change?.after).toBe('Manager with technical background');
    expect(accepted(xml)[1]).toBe('Manager with technical background with over 15 years, Data Warehouse, including banking. Founder.');
    expect(rejected(xml)[1]).toBe(master);
  });
  it('other words at the start are a problem, nothing changed', () => {
    const d = doc(header + summary);
    expect(setSummaryStart(d, 'Director', 'Manager')).toMatchObject({ xml: d, change: null, problem: expect.stringContaining('Director') });
  });
});

describe('boldPhrases (what the vacancy is about)', () => {
  const plain = '<w:rPr><w:rFonts w:ascii="Arial"/><w:sz w:val="20"/></w:rPr>';
  const line = `<w:p>${run('I lead AI trans', plain)}${run('formation across teams &amp; more.', plain)}</w:p>`;
  /** The formatting rejected: each changed run gets its old properties back. */
  const unbold = (xml: string) => xml.replace(/<w:rPr>(?:(?!<\/w:rPr>)[\s\S])*<w:rPrChange [^>]*>([\s\S]*?)<\/w:rPrChange><\/w:rPr>/g, '$1');
  it('is a tracked change of formatting over the runs it spans; the text stays, rejecting gives the look back', () => {
    const { xml, done, missing } = boldPhrases(doc(line), ['AI transformation across teams', 'not there', 'AI transformation across teams']);
    expect([done, missing]).toEqual([['AI transformation across teams'], ['not there']]);
    expect(texts(xml)).toEqual(texts(doc(line)));
    const bold = [...xml.matchAll(/<w:r>(<w:rPr>(?:(?!<w:t\b)[\s\S])*<\/w:rPrChange><\/w:rPr>)<w:t[^>]*>([^<]*)/g)];
    expect(bold.map((m) => m[2])).toEqual(['AI trans', 'formation across teams']);
    expect(bold[0]![1]).toMatch(/^<w:rPr><w:rFonts w:ascii="Arial"\/><w:b\/><w:bCs\/><w:sz w:val="20"\/><w:rPrChange [^>]*w:author="JobPanic"[^>]*><w:rPr>/);
    expect(unbold(xml)).toBe(doc(`<w:p>${run('I lead ', plain)}${run('AI trans', plain)}${run('formation across teams', plain)}${run(' &amp; more.', plain)}</w:p>`));
  });
  it('leaves what is bold already; never touches a tab inside or an inserted text', () => {
    const d = doc(header);
    expect(boldPhrases(d, ['Head of PMO'])).toEqual({ xml: d, done: [], missing: [] });
    const tab = doc('<w:p><w:r><w:t>one</w:t></w:r><w:r><w:tab/></w:r><w:r><w:t>two</w:t></w:r></w:p>');
    expect(boldPhrases(tab, ['onetwo'])).toEqual({ xml: tab, done: [], missing: ['onetwo'] });
    const added = setClauseAfter(doc(`<w:p>${run('expert in Big Data.', plain)}</w:p>`), 'Big Data', ', including crypto').xml;
    expect(boldPhrases(added, ['Data, including']).missing).toEqual(['Data, including']);
    expect(boldPhrases(added, ['Big Data']).done).toEqual(['Big Data']);
  });
  it('stops at the limit, in the order given; one that overlaps an earlier one adds its rest; another hyphen or case is found', () => {
    const d = doc(`<w:p>${run('Led AI\u2011powered chat and data lake work.', plain)}</w:p>`);
    expect(boldPhrases(d, ['data lake', 'nowhere', 'ai-powered chat', 'work'], undefined, 2)).toMatchObject({ done: ['data lake', 'ai-powered chat'], missing: ['nowhere'] });
    expect(boldPhrases(d, ['ata lake', 'data la']).missing).toEqual(['ata lake', 'data la']); // whole words only
    const over = boldPhrases(d, ['chat and data', 'data lake']);
    expect(over.done).toEqual(['chat and data', 'data lake']);
    expect(texts(over.xml)).toEqual(texts(d));
    expect(over.xml).toMatch(/<w:t xml:space="preserve"> lake<\/w:t>/);
  });
  it('two spaces read as one; text inserted by another edit gives way to the next paragraph', () => {
    const d = doc(header + `<w:p>${run('In software  delivery (PMP).', plain)}</w:p>`);
    const titled = setHeaderTitle(d, 'Head of Software Delivery').xml;
    const { xml, done } = boldPhrases(titled, ['software delivery (PMP)', 'software delivery']);
    expect(done).toEqual(['software delivery (PMP)']);
    expect(texts(xml)).toEqual(texts(titled));
    const twice = setHeaderTitle(doc(`<w:p>${run('Alex | PMO', plain)}${run(' (software delivery)', plain)}</w:p>`), 'Software Delivery lead (software delivery)').xml;
    expect(boldPhrases(twice, ['software delivery']).done).toEqual(['software delivery']); // further on in the same paragraph
    expect(boldPhrases(titled, ['software delivery'])).toMatchObject({ done: ['software delivery'], missing: [] });
  });
  it('a run without properties of its own', () => {
    expect(boldPhrases(doc('<w:p><w:r><w:t>AI lab</w:t></w:r></w:p>'), ['AI']).xml).toMatch(/<w:rPr><w:b\/><w:bCs\/><w:rPrChange [^>]*><w:rPr\/><\/w:rPrChange><\/w:rPr>/);
  });
});

describe('appendToTitles (AI vacancies)', () => {
  const h2 = (t: string) => `<w:p><w:pPr><w:pStyle w:val="Heading2"/></w:pPr>${run(t)}</w:p>`;
  const body = (t: string) => `<w:p>${run(t)}</w:p>`;
  const exp = doc(header + h2('Not a job (before Experience)') + `<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr>${run('Experience')}</w:p>` +
    h2('CEO') + body('SClaude') + h2('Senior Program Manager') + body('Acme Health') + h2('Scrum Master'));
  const opts = { heading: 'Experience', style: 'Heading2', suffixes: [', Owner of SClaude', ', AI Lab Lead'] };
  it('appends to the first two titles after Experience, one insertion each, nothing deleted', () => {
    const { xml, changes } = appendToTitles(exp, opts);
    expect(changes.map((c) => c.title)).toEqual(['CEO', 'Senior Program Manager']);
    expect(accepted(xml)).toContain('CEO, Owner of SClaude');
    expect(accepted(xml)).toContain('Senior Program Manager, AI Lab Lead');
    expect(accepted(xml)).toContain('Scrum Master');
    expect(accepted(xml)).toContain('Not a job (before Experience)');
    expect(xml).not.toContain('<w:del ');
    expect((xml.match(/<w:ins /g) ?? []).length).toBe(2);
  });
  it('formats the suffix: not bold, 10 pt, on top of the title formatting (the title itself unchanged)', () => {
    const bold = `<w:p><w:pPr><w:pStyle w:val="Heading2"/></w:pPr><w:r><w:rPr><w:rFonts w:eastAsia="Calibri"/><w:b/><w:sz w:val="28"/><w:lang w:val="en-US"/></w:rPr><w:t>CEO</w:t></w:r></w:p>`;
    const { xml } = appendToTitles(doc(`<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr>${run('Experience')}</w:p>` + bold), { ...opts, format: { bold: false, sizePt: 10 } });
    const ins = xml.match(/<w:ins [^>]*><w:r>(<w:rPr>.*?<\/w:rPr>)/)![1];
    expect(ins).toBe('<w:rPr><w:rFonts w:eastAsia="Calibri"/><w:b w:val="0"/><w:bCs w:val="0"/><w:sz w:val="20"/><w:szCs w:val="20"/><w:lang w:val="en-US"/></w:rPr>');
    expect(xml).toContain('<w:rPr><w:rFonts w:eastAsia="Calibri"/><w:b/><w:sz w:val="28"/><w:lang w:val="en-US"/></w:rPr><w:t>CEO</w:t>');
    expect(withFormat('', { bold: true })).toBe('<w:rPr><w:b/><w:bCs/></w:rPr>');
  });
  it('inserts at the end of the title even when its last word ends the suffix too', () => {
    const d = doc(`<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr>${run('Experience')}</w:p>` + h2('AI Lead'));
    const { xml } = appendToTitles(d, { ...opts, suffixes: [', AI Laboratory Lead'] });
    expect(xml.match(/<w:ins [^>]*><w:r>.*?<w:t[^>]*>([^<]*)/)![1]).toBe(', AI Laboratory Lead');
    expect(accepted(xml)).toContain('AI Lead, AI Laboratory Lead');
  });
  it('renames the titles minimally and appends the suffix after the new name', () => {
    const d = doc(`<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr>${run('Experience')}</w:p>` + h2('Senior Project Manager') + body('x') + h2('Senior Project Manager'));
    const { xml, changes } = appendToTitles(d, { ...opts, suffixes: [', Owner of SClaude'], rename: ['Senior Program Manager', 'Senior Program Manager'] });
    expect(accepted(xml)).toContain('Senior Program Manager, Owner of SClaude');
    expect(accepted(xml).filter((t) => t === 'Senior Program Manager')).toHaveLength(1);
    expect(rejected(xml).filter((t) => t === 'Senior Project Manager')).toHaveLength(2);
    expect(xml.match(/<w:delText[^>]*>([^<]*)/g)!.map((m) => m.replace(/.*>/, ''))).toEqual(['Project', 'Project']);
    expect(changes.map((c) => [c.title, c.renamed, c.suffix])).toEqual([
      ['Senior Project Manager', 'Senior Program Manager', ', Owner of SClaude'],
      ['Senior Project Manager', 'Senior Program Manager', undefined],
    ]);
  });
  it('stops at the next section, keeps trailing spaces as one insertion, accepts "Heading2" />', () => {
    const h1 = (t: string) => `<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr>${run(t)}</w:p>`;
    const spaced = `<w:p><w:pPr><w:pStyle w:val="Heading2" /></w:pPr>${run('CEO ')}</w:p>`;
    const d = doc(h1('Experience') + spaced + body('SClaude') + h1('Education') + h2('MSc Computer Science'));
    const { xml, changes } = appendToTitles(d, opts);
    expect(changes.map((c) => c.title)).toEqual(['CEO']);
    expect(accepted(xml)).toContain('CEO, Owner of SClaude ');
    expect(accepted(xml)).toContain('MSc Computer Science');
    expect(xml).not.toContain('<w:del ');
  });
  it('section ends at a higher heading even when "Experience" has no style; partial match is reported', () => {
    const plain = (t: string) => `<w:p>${run(t)}</w:p>`;
    const h1 = (t: string) => `<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr>${run(t)}</w:p>`;
    const d = doc(plain('Experience') + h2('CEO') + h1('Education') + h2('MSc Computer Science'));
    const r = appendToTitles(d, opts);
    expect(r.changes.map((c) => c.title)).toEqual(['CEO']);
    expect(accepted(r.xml)).toContain('MSc Computer Science');
    expect(r.problem).toContain('1 из 2');
  });
  it('a heading styled like the titles: the section end is unknown, nothing is changed and it says why', () => {
    const d = doc(h2('Experience') + h2('CEO') + h2('Education') + h2('MSc'));
    const r = appendToTitles(d, opts);
    expect(r.changes).toEqual([]);
    expect(r.xml).toBe(d);
    expect(r.problem).toContain('тем же стилем');
  });
  it('tab inside one run, a leading tab, <w:tab />, a break: all skipped and reported', () => {
    const h1 = (t: string) => `<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr>${run(t)}</w:p>`;
    const oneRun = `<w:p><w:pPr><w:pStyle w:val="Heading2"/></w:pPr><w:r><w:rPr><w:b/></w:rPr><w:t>Senior PM</w:t><w:tab/><w:t>2020 – present</w:t></w:r></w:p>`;
    const leading = `<w:p><w:pPr><w:pStyle w:val="Heading2"/></w:pPr><w:r><w:tab /></w:r>${run('CEO')}</w:p>`;
    const r = appendToTitles(doc(h1('Experience') + oneRun + leading), opts);
    expect(r.changes).toEqual([]);
    expect(r.xml).not.toContain('<w:ins ');
    expect((r.problem ?? '').match(/спецсимвол/g)).toHaveLength(2);
  });
  it('the inserted suffix takes the formatting of the run it continues', () => {
    const h1 = (t: string) => `<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr>${run(t)}</w:p>`;
    const t = `<w:p><w:pPr><w:pStyle w:val="Heading2"/></w:pPr><w:r><w:rPr><w:i/></w:rPr><w:t xml:space="preserve">Senior </w:t></w:r><w:r><w:rPr><w:b/></w:rPr><w:t>PM</w:t></w:r></w:p>`;
    const r = appendToTitles(doc(h1('Experience') + t), { ...opts, suffixes: [', AI'] });
    expect(r.xml).toMatch(/<w:ins [^>]*><w:r><w:rPr><w:b\/><\/w:rPr><w:t xml:space="preserve">, AI<\/w:t>/);
  });
  it('says why nothing matched', () => {
    expect(appendToTitles(doc(header), opts).problem).toContain('Experience');
  });
  it('does not append twice', () => {
    const once = appendToTitles(exp, opts).xml;
    const accepted1 = once.replace(/<w:ins\b[^>]*>([\s\S]*?)<\/w:ins>/g, '$1');
    expect(appendToTitles(accepted1, opts).changes).toEqual([]);
  });
});

describe('impossible pinpoint edits are reported, not claimed', () => {
  it('header with a break inside the run: unchanged, with a problem', () => {
    const h = `<w:p><w:r><w:t xml:space="preserve">Alex | </w:t><w:br/><w:t>PM</w:t></w:r></w:p>`;
    const r = setHeaderTitle(doc(h), 'Senior PM');
    expect(r.change).toBeNull();
    expect(r.problem).toContain('не изменён');
  });
  it('Position body that cannot be edited in place is replaced whole', () => {
    const body = `<w:p><w:r><w:t xml:space="preserve">Lead </w:t><w:br/><w:t>delivery</w:t></w:r></w:p>`;
    const withPos = doc(header + `<w:p>${run('Position', '<w:rPr><w:sz w:val="40"/></w:rPr>')}</w:p>` + body);
    const { xml, change } = setPositionSection(withPos, 'Lead delivery and AI');
    expect(change).toBe('updated');
    expect(accepted(xml).slice(-1)).toEqual(['Lead delivery and AI']);
  });
});

describe('iteration 6 cases', () => {
  it('P-1: a replacement touching a run with a tab is not made; the header reports it', () => {
    const h = `<w:p><w:r><w:t xml:space="preserve">Alex | </w:t><w:tab/><w:t>Project Manager</w:t></w:r></w:p>`;
    const r = setHeaderTitle(doc(h), 'Program Director');
    expect(r.change).toBeNull();
    expect(r.xml).toContain('<w:tab/>');
    expect(r.problem).toBeTruthy();
  });
  it('Position with the same text is left alone', () => {
    const withPos = doc(header + `<w:p>${run('Position', '<w:rPr><w:sz w:val="40"/></w:rPr>')}</w:p><w:p>${run('Same text')}</w:p>`);
    const r = setPositionSection(withPos, 'Same text');
    expect(r.change).toBe('none');
    expect(r.xml).toBe(withPos);
  });
  it('a correct header with a leading space is not reported', () => {
    const h = `<w:p>${run(' Alex | Senior PM')}</w:p>`;
    const r = setHeaderTitle(doc(h), 'Senior PM');
    expect(r.change).toBeNull();
    expect(r.problem).toBeUndefined();
  });
  it('a title that needs no suffix is not reported even with a tab', () => {
    const h1 = (t: string) => `<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr>${run(t)}</w:p>`;
    const tabbed = `<w:p><w:pPr><w:pStyle w:val="Heading2"/></w:pPr>${run('CEO')}<w:r><w:tab/></w:r>${run('2020')}</w:p>`;
    const pm = `<w:p><w:pPr><w:pStyle w:val="Heading2"/></w:pPr>${run('PM')}</w:p>`;
    const r = appendToTitles(doc(h1('Experience') + pm + tabbed), { heading: 'Experience', style: 'Heading2', suffixes: [', AI', ''] });
    expect(r.problem).toBeUndefined();
  });
  it('missing summary anchor is a problem; a deleted mark goes before sectPr; self-closing rPr is reused', () => {
    expect(setClauseAfter(doc(header), 'Data Warehouse', ', x').problem).toContain('нет текста');
    const withPos = doc(header + `<w:p>${run('Position', '<w:rPr><w:sz w:val="40"/></w:rPr>')}</w:p><w:p><w:pPr><w:rPr/><w:sectPr><w:pgSz w:w="1"/></w:sectPr></w:pPr>${run('old')}</w:p>` + summary);
    const { xml } = setPositionSection(withPos, null);
    expect(xml).toMatch(/<w:pPr><w:rPr><w:del [^>]*\/><\/w:rPr><w:sectPr>/);
  });
});

describe('iteration 7 cases', () => {
  it('an empty position never empties the header', () => {
    const r = setHeaderTitle(doc(header), '');
    expect(r.change).toBeNull();
    expect(r.problem).toContain('нет названия');
  });
  it('a tab or break before the run text does not block an insertion at its end', () => {
    const para = `<w:p><w:r><w:br/><w:t>Expert in Data Warehouse</w:t></w:r>${run('.')}</w:p>`;
    const r = setClauseAfter(doc(para), 'Data Warehouse', ', including banking');
    expect(accepted(r.xml)[0]).toBe('Expert in Data Warehouse, including banking.');
  });
  it('P-1 for insertions: a run ending with a break gets nothing after it; reported', () => {
    const para = `<w:p><w:r><w:t>Expert in Data Warehouse</w:t><w:br/></w:r>${run('Next line.')}</w:p>`;
    const r = setClauseAfter(doc(para), 'Data Warehouse', ', including banking');
    expect(r.change).toBeNull();
    expect(r.xml).not.toContain('<w:ins ');
    expect(r.problem).toBeTruthy();
  });
});

describe('iteration 9 cases', () => {
  it("Word's lastRenderedPageBreak does not block an edit", () => {
    const h = `<w:p><w:r><w:rPr><w:b/></w:rPr><w:lastRenderedPageBreak/><w:t xml:space="preserve">Alex Doe | Head of PMO</w:t></w:r></w:p>`;
    const r = setHeaderTitle(doc(h), 'Head of Delivery');
    expect(r.change?.after).toBe('Alex Doe | Head of Delivery');
    expect(accepted(r.xml)[0]).toBe('Alex Doe | Head of Delivery');
  });
  it('P-1: a tab-only run inside the replaced text refuses the edit', () => {
    const h = `<w:p>${run('Alex | Senior')}<w:r><w:tab/></w:r>${run('Project Manager')}</w:p>`;
    const r = setHeaderTitle(doc(h), 'Delivery Director');
    expect(r.change).toBeNull();
    expect(r.xml).toContain('<w:tab/>');
    expect(r.problem).toBeTruthy();
  });
});

describe('pPrChange inside pPr', () => {
  it('a deleted paragraph mark goes before pPrChange, not into its inner pPr', () => {
    const para = `<w:p><w:pPr><w:jc w:val="left"/><w:pPrChange w:id="1" w:author="x"><w:pPr><w:jc w:val="both"/></w:pPr></w:pPrChange></w:pPr>${run('old')}</w:p>`;
    const withPos = doc(header + `<w:p>${run('Position', '<w:rPr><w:sz w:val="40"/></w:rPr>')}</w:p>` + para + summary);
    const { xml } = setPositionSection(withPos, null);
    expect(xml).toMatch(/<w:jc w:val="left"\/><w:rPr><w:del [^>]*\/><\/w:rPr><w:pPrChange/);
    expect(xml).not.toMatch(/<w:jc w:val="both"\/><w:rPr>/);
  });

  it('an insertion at the start never lands inside pPrChange', () => {
    const para = `<w:p><w:pPr><w:jc w:val="left"/><w:pPrChange w:id="1" w:author="x"><w:pPr><w:jc w:val="both"/></w:pPr></w:pPrChange></w:pPr>${run('Delivery lead')}</w:p>`;
    const withPos = doc(header + `<w:p>${run('Position', '<w:rPr><w:sz w:val="40"/></w:rPr>')}</w:p>` + para);
    const { xml } = setPositionSection(withPos, 'Senior Delivery lead');
    expect(xml).toContain('</w:pPrChange></w:pPr><w:ins ');
    expect(accepted(xml).slice(-1)).toEqual(['Senior Delivery lead']);
  });
});

describe('setPositionSection', () => {
  const withPos = doc(header + summary + `<w:p>${run('Position', '<w:rPr><w:sz w:val="40"/></w:rPr>')}</w:p><w:p>${run('old text')}</w:p>`);
  it('adds the section before sectPr', () => {
    const { xml, change } = setPositionSection(doc(header + summary), 'The company is looking for a PM.');
    expect(change).toBe('added');
    expect(texts(xml).slice(-2)).toEqual(['Position', 'The company is looking for a PM.']);
    expect(xml.indexOf('Position')).toBeLessThan(xml.indexOf('<w:sectPr'));
    expect(xml).toContain('<w:sz w:val="40"/>');
    expect(rejected(xml)).toEqual(['Alex Doe | Head of PMO', 'Summary']);
  });
  it('updates an existing section', () => {
    const { xml, change } = setPositionSection(withPos, 'new text');
    expect(change).toBe('updated');
    expect(texts(xml).slice(-2)).toEqual(['Position', 'new text']);
    expect(rejected(xml)).toContain('old text');
  });
  it('removes an old section when there are too few keywords', () => {
    const { xml, change } = setPositionSection(withPos, null);
    expect(change).toBe('removed');
    expect(texts(xml)).toEqual(['Alex Doe | Head of PMO', 'Summary']);
    expect(rejected(xml)).toEqual(['Alex Doe | Head of PMO', 'Summary', 'Position', 'old text']);
  });
});

describe('plainTitle', () => {
  it('drops tabs, breaks, emoji, symbols, "|", quotes and brackets; keeps title punctuation', () => {
    expect(plainTitle('Senior\tTechnical Program Manager\n')).toBe('Senior Technical Program Manager');
    expect(plainTitle('🚀 AI Program Manager ★ | Remote')).toBe('AI Program Manager - Remote');
    expect(plainTitle('"Head of Delivery" [EMEA] {x}')).toBe('Head of Delivery EMEA x');
    expect(plainTitle('C# Developer / R&D Lead (AI), Front-end')).toBe('C# Developer / R&D Lead (AI), Front-end');
    expect(plainTitle('• Delivery Manager –')).toBe('Delivery Manager');
    expect(plainTitle('.NET Tech Lead')).toBe('.NET Tech Lead');
    expect(plainTitle('Developer C++')).toBe('Developer C++');
    expect(plainTitle('Sr. Engineer, Jr.')).toBe('Sr. Engineer, Jr.');
    expect(plainTitle('Program Manager (★) Remote')).toBe('Program Manager Remote');
    expect(plainTitle('🚀 ★')).toBe('');
    expect(plainTitle('★ & ★')).toBe('');
    expect(plainTitle('Program Manager (★ AI) Remote')).toBe('Program Manager (AI) Remote');
    expect(plainTitle('Manager ((★))')).toBe('Manager');
  });
});

describe('standardTitle (the resume header; real positions)', () => {
  it.each([
    ['Engineering Manager, Error Tracking', 'Engineering Manager'],
    ['Senior Project Manager ERP Data Transformation', 'Senior Project Manager'],
    ['Project Manager Dual Role: IT & Business Solutions (Payments)', 'Project Manager'],
    ['Software Engineering Manager - Search Relevance - Elasticsearch', 'Software Engineering Manager'],
    ['Engineering Director: Fulfilment', 'Engineering Director'],
    ['Project Manager (SaaS)', 'Project Manager'],
    ['CTO (AI)', 'CTO'],
    ['Tech Lead / CTO (AI)', 'Tech Lead / CTO'],
    ['Director of Delivery, Applied AI', 'Director of Delivery'],
    ['Senior Director of Engineering (AI)', 'Senior Director of Engineering'],
    ['Head of Enterprise Process Excellence', 'Head of Enterprise Process Excellence'],
    ['Senior Manager, Software Engineering', 'Senior Software Engineering Manager'],
    ['Senior Manager, Programs - Global Expansion and New Initiatives', 'Senior Program Manager'],
    ['Director, Applied AI Engineering', 'Director of Applied AI Engineering'],
    ['Product Owner/Manager (CRM/ERP)', 'Product Owner/Manager'],
    ['Program Manager for Data & BI', 'Program Manager'],
    ['Lead Program Manager', 'Lead Program Manager'],
    ['Senior Manager, Technical Program Management', 'Senior Technical Program Manager'],
    ['Product Manager Developer Experience', 'Product Manager'],
    ['Senior Project Manager & Scrum Master', 'Senior Project Manager & Scrum Master'],
    ['Lead Engineer, Growth', 'Lead Engineer'],
    ['Vice President, Engineering', 'Vice President of Engineering'],
    ['Managing Director, Delivery', 'Managing Director of Delivery'],
    ['Head of Delivery - Payments', 'Head of Delivery'],
    ['Lead to Cash Project Manager', 'Lead to Cash Project Manager'],
    ['Chief of Staff', 'Chief of Staff'],
    ['BO Transformation & Efficiency Manager', 'BO Transformation & Efficiency Manager'],
    ['Digital Supply Chain Systems PM', 'Digital Supply Chain Systems PM'],
    // Not told: left as they are.
    ['AI Demand, Value & Budget Owner', 'AI Demand, Value & Budget Owner'],
    ['Content Operations - Audiobooks', 'Content Operations - Audiobooks'],
    ['Руководитель по цифровой трансформации бизнес-процессов', 'Руководитель по цифровой трансформации бизнес-процессов'],
  ])('%s -> %s', (from, to) => expect(standardTitle(from)).toBe(to));
});

describe('cleanPositionTitle', () => {
  it('drops codes and gender markers', () => {
    expect(cleanPositionTitle('Technical Program Manager ID89740')).toBe('Technical Program Manager');
    expect(cleanPositionTitle('IT Project Manager Core Banking (m/w/d)')).toBe('IT Project Manager Core Banking');
    expect(cleanPositionTitle('Senior PM - Remote, Portugal')).toBe('Senior PM');
    expect(cleanPositionTitle('Delivery Lead (Req #123456)')).toBe('Delivery Lead');
  });
});
