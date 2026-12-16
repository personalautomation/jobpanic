import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CvChange } from '../../shared/company.ts';
import { type Application, setMasterLines, writeApplication } from './applications.ts';
import { cvChanges, cvLines, diffWords, sentCvDiff } from './cv-diff.ts';

const p = (text: string, style = '') => `<w:p>${style && `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>`}<w:r><w:t>${text}</w:t></w:r></w:p>`;
const doc = (...paras: string[]) => `<w:document><w:body>${paras.join('')}</w:body></w:document>`;
const MASTER = [
  p('Alex | Senior Project Manager', 'Heading1'), p('Summary', 'Heading1'), p('One two three four five six seven eight nine ten companies).'),
  p('Experience', 'Heading1'), p('Senior Project Manager', 'Heading2'), p('SClaude'), p('Did a thing'),
  p('Senior Project Manager', 'Heading2'), p('Acme Health'), p('Technologies: Angular, Java'),
];
const changed = (edits: Record<number, string>) => doc(...MASTER.map((x, i) => edits[i] ?? x));
const show = (changes: CvChange[]) =>
  changes.map((c) => `${c.where}: ${c.parts.map((x) => (x.kind === 'removed' ? `[-${x.text}-]` : x.kind === 'added' ? `[+${x.text}+]` : x.text)).join('')}`);
const compare = (copy: string) => show(cvChanges(cvLines(doc(...MASTER)), cvLines(copy)));

describe('changes of a sent resume', () => {
  it('says what changed and where; of two equal job titles, the one changed', () => {
    const copy = changed({
      0: p('Alex | AI Project Manager', 'Heading1'),
      2: p('One two three four five six seven eight nine ten companies), including fintech.'),
      7: p('CEO', 'Heading2'),
      9: p('Technologies: Angular, Kubernetes, Java'),
    });
    expect(compare(copy)).toEqual([
      'Заголовок: Alex | [-Senior-][+AI+] Project Manager',
      'Summary: … nine ten companies)[+, including fintech+].',
      'Acme Health: [-Senior Project Manager-][+CEO+]',
      'Acme Health: Technologies: Angular, [+Kubernetes, +]Java',
    ]);
  });

  it('added and removed lines', () => {
    expect(compare(changed({ 6: '', 2: MASTER[2] + p('A new line') }))).toEqual(['Summary: [+A new line+]', 'SClaude: [-Did a thing-]']);
  });

  it('a removed job is under its own employer, and what is above the first section is the header', () => {
    expect(compare(changed({ 7: '', 8: '', 9: '' })).every((c) => c.startsWith('Acme Health: '))).toBe(true);
    const withContact = (mail: string) => cvLines(doc(MASTER[0]!, p(mail), ...MASTER.slice(1)));
    expect(show(cvChanges(withContact('old'), withContact('new')))).toEqual(['Заголовок: [-old-][+new+]']);
  });

  it('never the Position section, of either file', () => {
    const position = p('Position') + p('The company is looking for a PM');
    expect(compare(doc(...MASTER, position))).toEqual([]);
    expect(cvChanges(cvLines(doc(...MASTER, position)), cvLines(doc(...MASTER)))).toEqual([]);
  });

  it('leaves out deleted and moved-away content, never what is beside it; a tab or any line break is a space', () => {
    const xml = doc('<w:p><w:pPr><w:tabs><w:tab w:val="left" w:pos="1"/></w:tabs></w:pPr><w:r><w:t>A</w:t><w:tab/><w:t>B</w:t></w:r><w:del w:id="1"><w:r><w:delText>old</w:delText></w:r></w:del><w:ins w:id="2"><w:r><w:t>new</w:t></w:r></w:ins></w:p>');
    expect(cvLines(xml).map((l) => l.text)).toEqual(['A Bnew']);
    const moved = doc('<w:p><w:pPr><w:rPr><w:moveFrom w:id="1"/></w:rPr></w:pPr><w:r><w:t>kept</w:t><w:br w:clear="all"/><w:t>too</w:t></w:r><w:del w:id="2"><w:r><w:tab/></w:r></w:del><w:moveFrom w:id="3"><w:r><w:t>away</w:t></w:r></w:moveFrom></w:p>');
    expect(cvLines(moved).map((l) => l.text)).toEqual(['kept too']);
  });

  it('joins changes with only a space between them', () => {
    expect(diffWords('Head of PMO', 'Big New Name')).toEqual([{ kind: 'removed', text: 'Head of PMO' }, { kind: 'added', text: 'Big New Name' }]);
  });
});

describe('sentCvDiff', () => {
  let root: string;
  let folder: string;
  const app = { createdAt: '2026-01-01T00:00:00.000Z', cvFile: 'CV_.docx', masterFile: 'CV.docx' } as Application;
  const docx = async (file: string, xml: string) =>
    fs.writeFileSync(file, await new JSZip().file('word/document.xml', xml).generateAsync({ type: 'nodebuffer' }));
  beforeEach(async () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'cv-diff-'));
    folder = path.join(root, 'app');
    fs.mkdirSync(folder);
    await docx(path.join(root, 'CV.docx'), doc(...MASTER));
    await docx(path.join(folder, 'CV_.docx'), changed({ 7: p('CEO', 'Heading2') }));
  });
  afterEach(() => fs.rmSync(root, { recursive: true }));
  const diff = async (a = app) => (await sentCvDiff({ folder, app: a }, root)) as any;

  it("an older copy: today's template, and whether it was edited since", async () => {
    expect(await diff()).toMatchObject({ master: 'CV.docx', masterChanged: true, changes: [{ where: 'Acme Health' }] });
    fs.writeFileSync(path.join(folder, 'changes.md'), '');
    fs.utimesSync(path.join(root, 'CV.docx'), 1, 1);
    expect((await diff()).masterChanged).toBe(false);
  });

  it('the template as it was when the copy was made, also when it is gone', async () => {
    writeApplication(folder, app);
    setMasterLines(folder, cvLines(changed({ 7: p('CEO', 'Heading2') })));
    fs.rmSync(path.join(root, 'CV.docx'));
    expect(await diff()).toEqual({ master: 'CV.docx', masterChanged: false, changes: [] });
  });

  it('never throws', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect((await diff({ ...app, cvFile: '' })).problem).toBeTruthy();
    expect((await diff({ ...app, cvFile: 'x.docx' })).problem).toContain('x.docx');
    fs.writeFileSync(path.join(folder, 'CV_.docx'), 'broken');
    expect((await diff()).problem).toContain('журнале');
    fs.rmSync(path.join(root, 'CV.docx'));
    expect((await diff()).problem).toContain('CV.docx');
    vi.restoreAllMocks();
  });
});
