import { matchAddress } from '../../shared/match.ts';
import fs from 'node:fs';
import path from 'node:path';
import { type AnalysisResult, type CvTemplate, type Highlight, cvTemplate, type PostProcessed, answerOf, appTemplate, lineNumber, masterFolder, templateLabel, templateOfFile, templateLine, shortLabel } from '../../shared/analysis.ts';
import { locale, q, tr } from '../../shared/i18n.ts';
import { ruleFile, toWindowsPath } from './config.ts';
import { tailorDocx, type TailorResult } from './docx.ts';
import { type RunFormat, cleanPositionTitle, plainTitle, standardTitle } from './docx-xml.ts';
import { type Text, say } from '../../shared/config.ts';
import { isNamed } from '../../shared/company.ts';
import { readCvLines } from './cv-diff.ts';
import { closeDocument } from './word.ts';
import {
  type Application,
  type ApplicationRef,
  applicationFolderName,
  findApplication,
  hasAddress,
  listApplications,
  listing,
  makeFolder,
  readApplication,
  setMasterLines,
  setVacancyText,
  updateApplication,
  vacancyText,
  writeApplication,
} from './applications.ts';
import { letterFiles } from './cover-letter.ts';
import { canonicalUrl, sameLink } from '../../shared/urls.ts';
import { findMatches, findSession, savedDescription, vacancyGroup } from './vacancy-match.ts';
import { setMainUrl } from './main-url.ts';
import { metaOf, sessionDoc, sessionText } from './session-docs.ts';

/** Master resume for a template: the .docx in its folder (masterCV\\PM, masterCV\\Director). */
export function findMasterCv(masterCvDir: string, template: CvTemplate): string {
  if (!fs.existsSync(masterCvDir)) throw new Error(tr(`Нет папки мастер-резюме: ${toWindowsPath(masterCvDir)}`, `No master resume folder: ${toWindowsPath(masterCvDir)}`));
  // One folder per template (masterCV\PM, masterCV\Director): the file name says nothing.
  const dir = path.join(masterCvDir, masterFolder(template));
  const docs = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.toLowerCase().endsWith('.docx') && !f.startsWith('~$')) : [];
  if (docs.length > 1) throw new Error(tr(`В ${toWindowsPath(dir)} несколько .docx (${docs.join(', ')}): оставьте одно мастер-резюме.`, `${toWindowsPath(dir)} holds several .docx files (${docs.join(', ')}): keep one master resume.`));
  if (!docs.length) throw new Error(tr(`В ${toWindowsPath(dir)} нет резюме для шаблона ${templateLabel(template)}.`, `${toWindowsPath(dir)} has no resume for the ${templateLabel(template)} template.`));
  return path.join(dir, docs[0]!);
}

/** masterFile in the application: the master's path in masterCV with its template folder ("PM/CV_X.docx"). */
const masterName = (masterCvDir: string, file: string): string => path.relative(masterCvDir, file).split(path.sep).join('/');

/** The master an application names; an older one names a bare file of the flat layout: today's master of its template. */
export function masterPath(masterCvDir: string, masterFile: string): string | null {
  const named = path.join(masterCvDir, masterFile);
  if (fs.existsSync(named)) return named;
  try {
    return findMasterCv(masterCvDir, templateOfFile(masterFile));
  } catch {
    return null;
  }
}

interface PreparedCv {
  folder: string;
  file: string;
  created: boolean;
  app: Application;
  /** For the panel: why the job titles were not renamed (an unusual position name). */
  note?: string;
  /** Open it in Word for review (the caller does, in the folder's queue); not a copy already sent. */
  open: boolean;
}

interface SessionInfo {
  id: string;
  /** The aggregator page's session, when this one is of the original posting found from it. */
  sourceOf?: string;
  processed: PostProcessed;
  url: string;
  description: string;
  /** Kept apart (a collision of ids): its address finds no folder. */
  apart?: boolean;
}

export function readSession(sessionDir: string): SessionInfo {
  const processed = JSON.parse(fs.readFileSync(path.join(sessionDir, 'result.json'), 'utf8')) as PostProcessed;
  const meta = metaOf(sessionDir);
  const description = savedDescription(sessionText(sessionDir));
  const id = path.basename(sessionDir);
  return { id, sourceOf: meta.sourceOf, processed, url: meta.url, description, apart: meta.apart };
}

/** The vacancy's analyses, this one too. */
type Group = ReturnType<typeof vacancyGroup>;

function folderFor(s: SessionInfo, group: Group, sessionsDir: string, rootDir: string, apps: ApplicationRef[]): ApplicationRef | null {
  // Kept apart (a collision of ids): its address finds no folder, only its text does.
  const url = s.apart ? '' : s.url;
  const found =
    listing(apps, s.id) ??
    (url ? apps.find((a) => hasAddress(a, canonicalUrl(url))) : undefined) ??
    findApplication(rootDir, { sessionIds: group.ids, url, description: s.description }, apps);
  if (found) return found;
  // The folder can have another page's text: one of the vacancy's analyses may be a copy of an analysis in it.
  const same = group.sessions.flatMap((x) => findMatches(sessionsDir, x, x.id)).filter((m) => m.same).map((m) => m.sessionId);
  const { ids } = vacancyGroup(sessionsDir, same);
  return apps.find((a) => a.app.sessionIds.some((id) => ids.includes(id))) ?? null;
}

/** The position for the resume. Plain first, then the fallback: a position made only of symbols becomes "" and must not win. */
export const positionOf = (r: AnalysisResult) => plainTitle(r.vacancy.position ?? '') || plainTitle(cleanPositionTitle(r.vacancy.title));

/**
 * The vacancy folder of this analysis, if one exists: the one that lists it, else has its address, else lists another
 * analysis of the vacancy (see vacancyGroup), else has its text, else lists a copy of one of those analyses (or its
 * group). The only lookup: what is shown is what the buttons change.
 */
export function applicationOf(sessionDir: string, rootDir: string, apps = listApplications(rootDir)): ApplicationRef | null {
  const id = path.basename(sessionDir);
  const sessionsDir = path.dirname(sessionDir);
  // Listed: without reading the session, whose files may be damaged.
  return listing(apps, id) ?? folderFor(readSession(sessionDir), vacancyGroup(sessionsDir, [id]), sessionsDir, rootDir, apps);
}

/**
 * The vacancy folder for this analysis: found (and linked to this session) or created as
 * "<Company> (<Position>) <date time>" with its application and text (the analysis's).
 * A new one is added to `apps`, see findApplication. `noFolder`: a new one is only a row of the database, its folder made when a file goes there (`prepareCv`);
 * it keeps no master: the analysis the first resume is made from decides it, and the position unless the user edited it (`edit.ts`). `found`: what applicationOf gave, when it was asked (it is slow).
 */
export function ensureApplication(opts: { sessionDir: string; rootDir: string; masterCvDir: string; apps?: ApplicationRef[]; found?: ApplicationRef | null; noFolder?: true }): ApplicationRef {
  const sessionsDir = path.dirname(opts.sessionDir);
  const s = readSession(opts.sessionDir);
  const group = vacancyGroup(sessionsDir, [s.id]);
  const r = s.processed.result;
  const apps = opts.apps ?? listApplications(opts.rootDir);
  let ref = opts.found !== undefined ? opts.found : folderFor(s, group, sessionsDir, opts.rootDir, apps);
  // With the vacancy's other analyses and their addresses, unless another folder has them already: each of those
  // pages, also analysed again, must find this folder and its status.
  const others = group.sessions.filter((x) => x.id !== s.id && !apps.some((a) => a !== ref && (a.app.sessionIds.includes(x.id) || hasAddress(a, canonicalUrl(matchAddress(x))))));
  const ids = [s.id, ...others.map((x) => x.id)];
  // Not the address of one kept apart (a collision of ids): it is another vacancy's too, and a folder is found by its addresses;
  // its own folder gets it only as the main link (chooseMainUrl, from its analyses).
  const addUrls = (urls: string[]) => {
    const had = urls.length;
    for (const url of [matchAddress(s), ...others.map(matchAddress)]) if (url && !urls.some((u) => sameLink(u, url))) urls.push(url);
    return urls.length > had;
  };
  // An aggregator can hide the company that the original posting names. Only the original may name it, the last one:
  // a page another original was found from can be an agency's, also when the last one names no company (then none: a
  // missed match is fine, a wrong one is not).
  const { sessions } = group;
  const aggregators = sessions.filter((x) => sessions.some((y) => y.sourceOf === x.id)).map((x) => canonicalUrl(x.url));
  const original = sessions.find((x) => x.sourceOf && isNamed(x.company) && !aggregators.includes(canonicalUrl(x.url)))?.company;
  if (!ref) {
    // The master is optional here (marking "applied" needs no resume); prepareCv resolves it again.
    let masterFile: string | undefined;
    try {
      if (!opts.noFolder) masterFile = masterName(opts.masterCvDir, findMasterCv(opts.masterCvDir, cvTemplate(r)));
    } catch {}
    const company = !isNamed(r.vacancy.company) && original ? original : r.vacancy.company;
    const folder = makeFolder(opts.rootDir, applicationFolderName(company, r.vacancy.title), !opts.noFolder);
    const app: Application = {
      noFolder: opts.noFolder,
      createdAt: new Date().toISOString(),
      company,
      title: r.vacancy.title,
      position: positionOf(r),
      urls: [],
      sessionIds: ids,
      masterFile,
      cvFile: '',
      status: 'prepared',
    };
    addUrls(app.urls);
    setMainUrl(folder, app, sessionsDir);
    ref = { folder, app };
    opts.apps?.push(ref); // before the writing: one half written must not get a second folder
    writeApplication(folder, app);
  } else {
    // As it is now, not as the list was read: a change made meanwhile (two folders joined) is kept.
    const app = (ref.app = readApplication(ref.folder) ?? ref.app);
    let dirty = addUrls(app.urls);
    for (const id of ids) if (!app.sessionIds.includes(id)) (app.sessionIds.push(id), (dirty = true));
    if (original && !isNamed(app.company)) ((app.company = original), (dirty = true)); // the folder keeps its name
    if (setMainUrl(ref.folder, app, sessionsDir)) dirty = true;
    if (dirty) writeApplication(ref.folder, app);
  }
  if (vacancyText(ref.folder) === null) setVacancyText(ref.folder, sessionText(opts.sessionDir));
  return ref;
}

/** The specific keywords the resume lacks (step E), each once; an older session has no list. */
const lacking = (r: AnalysisResult) => {
  const all = r.position_section?.missing?.map((k) => k.trim()).filter(Boolean);
  return all && [...new Map(all.map((k) => [k.toLowerCase(), k])).values()];
};

/**
 * The Position section goes into the copy when the resume lacks more than `min` of the vacancy's specific keywords (step E;
 * the user's decision, 2026-12-24), also for a template chosen by hand (the two resumes differ little in them). An older
 * session has no such list: enough keywords in all and the model did not say the q8 resume already has them.
 */
export const positionWanted = (r: AnalysisResult, min: number, template: CvTemplate) =>
  r.position_section?.missing
    ? lacking(r)!.length > min
    : r.keywords.length >= min && (template !== cvTemplate(r) || r.position_section?.needed !== false);

/** "CV_X.docx" -> "CV_X_.docx" when the copy has the Position section, so it is visible in the name. */
export function copyName(masterFile: string, withPosition: boolean): string {
  const ext = path.extname(masterFile);
  const base = path.basename(masterFile, ext).replace(/_+$/, '');
  return `${base}${withPosition ? '_' : ''}${ext}`;
}

/**
 * Copies the master resume into the vacancy folder and tailors it (title line, Position section,
 * industry clause in the summary and its first words, the job titles) as tracked changes, writes changes.md; the caller opens it in Word for review. An existing copy is never
 * re-tailored in place (it may be edited): only one built from an older analysis and not yet accepted is
 * moved to old\ and built again (see below), or one whose template the user switches (`template`).
 */
export async function prepareCv(opts: {
  sessionDir: string;
  rootDir: string;
  masterCvDir: string;
  positionMinKeywords: number;
  /** The user's choice instead of the answer to question 8; kept for the vacancy until switched again. */
  template?: CvTemplate;
}): Promise<PreparedCv> {
  const { folder, app } = ensureApplication(opts);
  if (opts.template && app.status === 'applied') throw new Error(tr('Отклик уже отправлен: шаблон резюме не меняю.', 'The application was already sent: the resume template stays.'));
  let sessionDir = opts.sessionDir;
  let session = readSession(sessionDir);
  const existing = app.cvFile && path.join(folder, app.cvFile);
  const has = !!existing && fs.existsSync(existing);
  // A copy built from an older analysis (session ids sort by time; a DST fall-back hour can misorder
  // them — left, at the user's decision: the copy is then just not rebuilt) and not yet accepted or sent
  // is rebuilt from this one: the user re-analysed because the old analysis was wrong. Not for the
  // original-posting tab's own analysis of the same vacancy (sourceOf = the copy's session), and never
  // from an older session's link, so two panels of one vacancy do not ping-pong. The new analysis decides
  // the master and the position too. The new copy is built first; only then the old copy, its changes.md
  // and the vacancy's text (as vacancy.md) go to old\ (nothing typed into it is lost, it cannot be dragged into a form by
  // mistake). A failure before the old copy moves (no master, a Word lock) leaves the folder as it was.
  const newer = !app.cvSessionId || (session.id > app.cvSessionId && session.sourceOf !== app.cvSessionId);
  // Switching the template rebuilds an accepted copy too (the user asks for it), from the analysis the copy was built
  // from unless this one is newer: an older panel must not bring its analysis back. The same analysis keeps the
  // position and the vacancy's text.
  const switching = has && !!opts.template && appTemplate(app, undefined) !== opts.template;
  const rebuild = has && app.status !== 'applied' && (switching || (newer && !app.readyAt));
  const builtFrom = path.join(path.dirname(opts.sessionDir), app.cvSessionId ?? '');
  const refresh = rebuild && (newer || !sessionDoc(builtFrom, 'meta.json'));
  if (rebuild && !refresh) session = readSession((sessionDir = builtFrom));
  const r = session.processed.result;
  const chosen = opts.template ?? app.chosenTemplate;
  const created = !has || rebuild;
  // Of a vacancy that had only a linked letter: an analysis's position gives way to this one's, the user's stays.
  const ofAnalysis = created && !refresh && app.sessionIds.some((id) => {
    const dir = findSession(path.dirname(opts.sessionDir), id);
    return !!dir && fs.existsSync(path.join(dir, 'result.json')) && positionOf(readSession(dir).processed.result) === app.position;
  });
  const position = refresh || (app.noFolder && ofAnalysis) ? positionOf(r) : app.position;
  // The header: cut to its standard name, but as it is when the user typed it.
  const heading = refresh || ofAnalysis ? standardTitle(plainTitle(position)) : plainTitle(position);
  let file = existing || '';
  const named = !refresh && app.masterFile && (!chosen || templateOfFile(app.masterFile) === chosen) && masterPath(opts.masterCvDir, app.masterFile);
  const master = named || (created ? findMasterCv(opts.masterCvDir, chosen ?? cvTemplate(r)) : '');
  // The edits follow the master actually copied (fixed by the application's first session), not the
  // template of the session clicked: the Director (pmo) resume gets only its technicalTitles (with summaryStart) or deliveryTitle edits, whichever session asks.
  const copied = created ? masterName(opts.masterCvDir, master) : app.masterFile;
  const template = copied ? templateOfFile(copied) : cvTemplate(r);
  // Also for an existing copy: the panel note says again why its titles were left.
  const suffixId = suffixStrength(r);
  const titles = titleEditsFor(template, plainTitle(position), !!suffixId);
  let result = app;
  if (created) {
    const withPosition = positionWanted(r, opts.positionMinKeywords, template);
    const bold = boldFor(r, template, position);
    const name = copyName(path.basename(master), withPosition);
    // The flag goes with the write below that names the file: a failure before it leaves the vacancy as it was.
    if (app.noFolder) fs.mkdirSync(folder, { recursive: true });
    // Tailor a temporary copy and move it in place only when it worked: a failed attempt must not
    // leave the raw master behind as if it were the finished copy.
    const tmp = path.join(folder, `.${name}.tmp`);
    fs.copyFileSync(master, tmp);
    let tailored: TailorResult;
    let masterLines: unknown;
    try {
      masterLines = await readCvLines(tmp);
      tailored = await tailorDocx(tmp, {
        position: heading,
        lookingFor: withPosition ? r.looking_for : null,
        summaryClause: summaryClauseFor(template, summaryIndustry(r).industry),
        summaryStart: titles.summaryStart,
        titles: titles.edits,
        bold: bold.items.map((x) => x.phrase),
      });
      if (rebuild) {
        // Sent while the new copy was being built ("Отклик отправлен" is not queued with this; accept is):
        // that copy is the one that went out — keep it, and do not reopen it (its close job is queued).
        const now = readApplication(folder);
        if (now?.status === 'applied') {
          fs.rmSync(tmp, { force: true });
          return { folder, file: existing, created: false, app: now, note: tr('Отклик уже отправлен: копию не пересобирал, осталась та, что ушла.', 'The application was already sent: the copy was not rebuilt, the one that went out stays.'), open: false };
        }
        // The letter was written for that resume: of another template it goes too, and is written anew.
        await archiveOld(folder, existing, refresh, app.cvSessionId, ['changes.md', ...(appTemplate(app, template) === template ? [] : letterFiles(folder))]);
      }
    } catch (e) {
      fs.rmSync(tmp, { force: true });
      throw e;
    }
    file = path.join(folder, name);
    // Before the copy is in place: if it fails, the next click builds the copy again, never beside another template's lines.
    setMasterLines(folder, masterLines);
    fs.renameSync(tmp, file);
    if (refresh) setVacancyText(folder, sessionText(sessionDir));
    // Only this copy's fields, over the file as it is now: a status marked meanwhile ("Отклик
    // отправлен") is kept. A new copy has unaccepted changes again.
    result = readApplication(folder) ?? app;
    Object.assign(result, { position, masterFile: masterName(opts.masterCvDir, master), cvFile: name, cvSessionId: session.id, chosenTemplate: chosen });
    delete result.readyAt;
    delete result.noFolder;
    if (result.status === 'ready') result.status = 'prepared';
    writeApplication(folder, result);
    fs.writeFileSync(
      path.join(folder, 'changes.md'),
      changesReport({
        master, template, position: heading, keywords: r.keywords.length,
        min: opts.positionMinKeywords, missing: lacking(r), notNeeded: !withPosition && r.keywords.length >= opts.positionMinKeywords ? r.position_section?.why || '—' : undefined, tailored, lookingFor: r.looking_for, industry: summaryIndustry(r),
        titlesWhy: titles.why, titlesReason: titles.reason, chosen: template === chosen, suffixLine: suffixId ? `${lineNumber(suffixId)}` : '', bold,
      }),
    );
  }
  const sentOn = !created && app.status === 'applied' ? new Date(app.appliedAt ?? '').toLocaleDateString(locale()) : '';
  const note = sentOn ? tr(`Отклик отправлен ${sentOn}: это та копия, она не меняется.`, `The application was sent on ${sentOn}: this is that copy, it does not change.`) : titles.skipped;
  return { folder, file, created, app: result, note, open: true };
}

/**
 * Moves a copy being replaced to old\ with its PDF (made on accepting), its changes.md and (when it is replaced too) the vacancy's text as vacancy.md, tagged with the analysis it was
 * built from. The copy goes first (closed in Word before): if Word still holds it, nothing has moved. The
 * others are rewritten anyway (the PDF on the next accept), so a failure to move them is not one.
 */
async function archiveOld(folder: string, copy: string, withVacancy: boolean, sessionId?: string, also = ['changes.md']): Promise<void> {
  await closeDocument(copy);
  const old = path.join(folder, 'old');
  fs.mkdirSync(old, { recursive: true });
  const tag = sessionId?.slice(0, 17) ?? new Date().toLocaleString('sv').replace(/\D/g, '').slice(0, 14);
  const move = (from: string) => {
    const { name, ext } = path.parse(from);
    let dest = path.join(old, `${name} ${tag}${ext}`);
    for (let n = 2; fs.existsSync(dest); n++) dest = path.join(old, `${name} ${tag} (${n})${ext}`);
    fs.renameSync(from, dest);
  };
  try {
    move(copy);
  } catch {
    throw new Error(tr(`Не удалось убрать старую копию ${path.basename(copy)} в old\\: её держит Word (например, открыт диалог). Закройте документ и нажмите ещё раз.`, `Could not move the old copy ${path.basename(copy)} to old\\: Word holds it (a dialog may be open). Close the document and press again.`));
  }
  const pdf = path.basename(copy).replace(/\.docx$/i, '.pdf');
  for (const f of [pdf, ...also])
    try {
      if (fs.existsSync(path.join(folder, f))) move(path.join(folder, f));
    } catch {}
  const text = withVacancy && vacancyText(folder);
  // Replaced by the new analysis's: kept beside the copy it was for (best effort, as the moves above: the rebuild goes on).
  try {
    if (text) fs.writeFileSync(path.join(old, `vacancy ${tag}.md`), text);
  } catch {}
}

/**
 * The copy edited elsewhere (Word on the phone, docs/mobile.md) put in place of this one: this one and its PDF go to old\,
 * changes.md stays (what the tool changed and why still holds); not accepted until "Accept all changes" again.
 */
export async function replaceCv(folder: string, copy: string, bytes: Buffer): Promise<Application> {
  await archiveOld(folder, copy, false, undefined, []);
  fs.writeFileSync(copy, bytes);
  return updateApplication(folder, (app) => {
    delete app.readyAt;
    if (app.status === 'ready') app.status = 'prepared';
  });
}

/** Path of the tailored copy for a session (without creating anything). */
export function locateCv(opts: { sessionDir: string; rootDir: string }): { folder: string; file: string } {
  const ref = applicationOf(opts.sessionDir, opts.rootDir);
  const file = ref && ref.app.cvFile && path.join(ref.folder, ref.app.cvFile);
  if (!ref || !file || !fs.existsSync(file)) throw new Error(tr(`Копия резюме ещё не создана: сначала нажмите на файл в пункте ${templateLine()}.`, `The resume copy is not created yet: click the file in line ${templateLine()} first.`));
  return { folder: ref.folder, file };
}

/** Keyed by a template's id (shared/config.ts templates) or, for the clauses, by a strength's id. */
interface CvTailoringRules {
  summaryAnchors: Record<CvTemplate, string>;
  summaryClauses: Record<string, string>;
  /** A strength whose clause wins over these, whatever their confidence, when both said yes (crypto over banking: its clause names both). */
  summaryClauseWins?: Record<string, string[]>;
  positionTitleStyle?: string;
  experienceHeading?: string;
  /** The strengths whose "yes" adds aiTitleSuffixes (q4, AI). */
  aiTitleSuffixesWhen?: string[];
  aiTitleSuffixes?: Record<CvTemplate, string[]>;
  aiTitleSuffixFormat?: RunFormat;
  renameTitles?: Record<CvTemplate, number>;
  /** What a vacancy may be about: `when` (a regex; `anyRole`: most vacancies of a manager ask for it: only when the position names it, docs/resume.md) is looked for in its keywords and position, `strengths` are ids whose "yes" counts too; the phrases of each template's master to make bold, as written there. */
  boldThemes?: { name: Text; when: string; anyRole?: boolean; strengths?: string[]; phrases: Record<CvTemplate, string[]> }[];
  /** For these templates: the index-th job title (from 1) becomes `title` when the position matches `when` (a regex). */
  deliveryTitle?: Record<CvTemplate, { index: number; title: string; when: string }>;
  /** For these templates: the first job titles become `titles` (an empty one stays) when the position matches `when`; when deliveryTitle matches too, its title becomes `delivery`; the summary that starts with `from` starts with `to`. */
  technicalTitles?: Record<CvTemplate, { titles: string[]; delivery?: string; summaryStart?: { from: string; to: string }; when: string }>;
}

/** rules/cv-tailoring.json, read on every use so edits apply without a restart. */
function cvRules(): CvTailoringRules | null {
  try {
    return JSON.parse(fs.readFileSync(ruleFile('cv-tailoring.json'), 'utf8'));
  } catch {
    return null;
  }
}

/** Confidence from which a strength's "yes" adds its summary clause. */
const INDUSTRY_MIN_CONFIDENCE = 50;

/** The strengths whose "yes" adds the title suffixes (aiTitleSuffixesWhen), the first that said yes. */
const suffixStrength = (r: AnalysisResult, rules = cvRules()): string | undefined =>
  (rules?.aiTitleSuffixesWhen ?? []).find((id) => answerOf(r, id)?.answer === 'yes');

/**
 * The strength for the summary clause: one of those with a clause in rules/cv-tailoring.json (summaryClauses, by the
 * strength's id), answered "yes" with confidence >= 50%; of several the most confident, on a tie the first in that list,
 * but one that another of them wins over (summaryClauseWins: crypto over banking, its clause names both) is out.
 */
export function summaryIndustry(r: AnalysisResult, rules = cvRules()): { industry: string | null; reason: string } {
  const ids = Object.keys(rules?.summaryClauses ?? {});
  const picks = ids.flatMap((id) => {
    const a = answerOf(r, id);
    return a?.answer === 'yes' && a.confidence >= INDUSTRY_MIN_CONFIDENCE ? [{ id, a }] : [];
  });
  const beaten = new Set(picks.flatMap((p) => rules?.summaryClauseWins?.[p.id] ?? []));
  const best = picks.filter((p) => !beaten.has(p.id)).reduce<(typeof picks)[number] | undefined>((b, p) => (!b || p.a.confidence > b.a.confidence ? p : b), undefined);
  const line = (id: string) => `${lineNumber(id) || id}`;
  if (best) return { industry: best.id, reason: tr(`пункт ${line(best.id)}: Да, ${best.a.confidence}%`, `line ${line(best.id)}: Yes, ${best.a.confidence}%`) };
  return { industry: null, reason: tr(`пункты ${ids.map(line).join(', ')} без «Да» с уверенностью от ${INDUSTRY_MIN_CONFIDENCE}%`, `lines ${ids.map(line).join(', ')} have no “Yes” with confidence from ${INDUSTRY_MIN_CONFIDENCE}%`) };
}

/**
 * The phrases to make bold, the most important first (the user's request, 2027-01-01): the model's choice for this vacancy (step G in
 * rules/ats-text.md), made for the resume of q8. For the other resume (taken by hand), or an older analysis, boldThemes: a theme weighs a
 * point for each keyword that names it, 2 when the position does, 2 for a "yes" of its strength; the general duties of a manager (`anyRole`) only when the position is about them.
 * `tailorDocx` stops at MAX_BOLD.
 */
export function boldFor(r: AnalysisResult, template: CvTemplate, position: string, rules = cvRules()): { byModel: boolean; items: Highlight[] } {
  if (r.highlights && template === cvTemplate(r)) return { byModel: true, items: r.highlights.filter((h) => h.phrase.trim()).map((h) => ({ ...h, phrase: h.phrase.trim() })) };
  const top = (rules?.boldThemes ?? [])
    .map((t) => {
      const when = new RegExp(t.when, 'i');
      if (t.anyRole && !when.test(position)) return { t, weight: 0 };
      const yes = t.strengths?.some((id) => { const a = answerOf(r, id); return a?.answer === 'yes' && a.confidence >= INDUSTRY_MIN_CONFIDENCE; });
      return { t, weight: r.keywords.filter((k) => when.test(k)).length + (when.test(position) ? 2 : 0) + (yes ? 2 : 0) };
    })
    .filter((x) => x.weight > 0)
    .sort((a, b) => b.weight - a.weight);
  return { byModel: false, items: top.flatMap(({ t }) => (t.phrases[template] ?? []).map((phrase) => ({ quality: say(t.name), phrase }))) };
}

/** Where and what to insert in the summary for this strength; null = leave the summary as it is. */
function summaryClauseFor(template: CvTemplate, industry: string | null): { anchor: string; clause: string } | null {
  const rules = cvRules();
  const clause = industry ? rules?.summaryClauses[industry] : undefined;
  const anchor = rules?.summaryAnchors[template];
  return clause && anchor ? { anchor, clause } : null;
}

/**
 * Alternatives with "/" in a position, for the i-th job title (the user's rule): Product and any other
 * alternative go when Project or Program is there (the candidate is more Project or Program); Project and
 * Program both there -> the 1st title gets Project, the 2nd Program; groups without these words stay. "Technical Project/Product Manager" ->
 * "Technical Project Manager"; "Project/Program Manager" -> "Project Manager", "Program Manager".
 */
function splitAlternatives(position: string, i: number): string {
  // A slash between whole titles ("Project Manager/Product Owner") is not a set of alternatives: a group
  // with a role word is left as it is. Every group is looked at ("AI/ML Project/Program Manager").
  const ROLE = /^(?:manager|lead|owner|master|director|head|engineer|analyst|coordinator|consultant|officer|specialist|architect)$/;
  return position.replace(/[\p{L}-]+(?:\s*\/\s*[\p{L}-]+)+/gu, (group) => {
    const words = group.split('/').map((w) => w.trim().toLowerCase());
    if (words.some((w) => ROLE.test(w))) return group;
    const cap = (w: string) => w[0]!.toUpperCase() + w.slice(1);
    // A level word among the alternatives stays in front ("Principal/Program" -> "Principal Program").
    const level = words.find((w) => /^(?:senior|sr\.?|principal|staff)$/.test(w));
    const pp = ['project', 'program'].filter((w) => words.includes(w));
    // Other alternatives next to Project/Program/Product go too (the user: one plain name, no "/").
    const pick = pp.length === 2 ? (i === 0 ? 'project' : 'program') : pp[0] ?? (words.includes('product') ? 'product' : '');
    return pick ? (level ? `${cap(level)} ${cap(pick)}` : cap(pick)) : group;
  });
}

// Maps, not objects: a word of the vacancy ("constructor") must not find Object's own keys.
const FAMILY = new Map(Object.entries({ project: 'Project', projects: 'Project', program: 'Program', programs: 'Program', programme: 'Program', product: 'Product', delivery: 'Delivery', release: 'Release', account: 'Account', integration: 'Integration', operations: 'Operations' }));
const MODIFIER = new Map(Object.entries({ technical: 'Technical', tech: 'Tech', it: 'IT' }));
const ROLE = new Map(Object.entries({ manager: 'Manager', lead: 'Lead', coordinator: 'Manager' }));
const ROLE_SLASH = new RegExp(`\\b(${[...ROLE.keys()].join('|')})\\s*\\/.*$`, 'i');

/**
 * The core of a position for a job title in the experience (the user's practice, 2026-12-08, from 100 applications):
 * "Senior " + [AI, 1st title only] + [Technical | Tech | IT] + one family word + Manager or Lead. Everything else goes:
 * the position is cut into pieces at a dash, comma, colon, bracket, "&" and "and", and the first piece with a core is kept (also
 * one in brackets or after a comma: "Engineering Manager (ex Project Lead)" -> "Senior Project Lead", with Technical for a technical role; the user chose to keep it so,
 * 2026-12-08, rather than review rarer cases further); qualifiers (Regional, Onboarding, Support, LIMS, Payment, Quality,
 * Digital, Implementation…), levels (Staff, Principal, Lead, Associate), what follows the role word ("… with Data & BI").
 * Coordinator becomes Manager; Senior inside the position goes ("Tech Projects Senior Manager"); a Tech, Technical or IT Manager
 * without a family word is a Project one ("Payment Tech Manager" -> "Senior Tech Project Manager"; the user, 2026-12-08).
 * No family word right before the role word = null: the master's title stays, or titleEditsFor's technicalTitles
 * ("AI Engagement Lead", "Transition Management Coordinator", "Scrum Master"; "Engineering Manager": technical).
 * AI goes only into the 1st title (SClaude, the user's own tool), and only when an AI word stands before the role word;
 * the 2nd (a real past employer) gets the plain core. `technical`: a role close to an engineering manager (technicalTitles) gets
 * Technical when it has no Technical, Tech or IT ("Engineering Project Manager" -> "Senior Technical Project Manager"; the user, 2026-12-08).
 */
function coreTitle(position: string, i: number, technical = false): string | null {
  const low = (w: string) => w.toLowerCase();
  // A slash after the role word is another title ("Project Manager/Product Owner"): it goes too.
  // Senior goes: every title begins with it ("Tech Projects Senior Manager"). A Tech, Technical or IT Manager without a
  // family word is a project's: read as "Tech Project Manager" ("Payment Tech Manager"); a Tech Lead is not.
  const wordsOf = (p: string) => {
    const ws = splitAlternatives(p, i).replace(ROLE_SLASH, '$1').split(/\s+/).filter((w) => w && !/^(?:senior|sr\.?)$/i.test(w));
    return ws.flatMap((w, k) => (low(w) === 'manager' && k > 0 && MODIFIER.has(low(ws[k - 1]!)) ? ['Project', w] : [w]));
  };
  // The last role word with a family word right before it ("Lead Program Manager": Manager; "Project Manager Lead": Manager).
  const coreAt = (w: string[]) => w.findLastIndex((x, k) => ROLE.has(low(x)) && k > 0 && FAMILY.has(low(w[k - 1]!)));
  // The first piece that has a core: "Project & Program Manager", "Tech Lead: Delivery Manager", "(Senior) Project Manager".
  const words = position.split(/\s+[-–—|]\s+|[,():]|\s+(?:&|and)\s+/i).map(wordsOf).find((w) => coreAt(w) >= 0);
  if (!words) return null;
  const r = coreAt(words);
  const before = words.slice(0, r);
  // A technical role (technicalTitles) without a modifier of its own gets Technical ("Engineering Project Manager").
  const own = r > 1 ? MODIFIER.get(low(words[r - 2]!)) : undefined;
  const modifier = own ?? (technical ? (before.map((w) => MODIFIER.get(low(w))).find(Boolean) ?? 'Technical') : undefined);
  const ai = i === 0 && before.some((w) => w.split('/').some((p) => /^(?:ai|agentic|genai|gen-ai|ml|llm)$/i.test(p)));
  return ['Senior', ai && 'AI', modifier, FAMILY.get(low(words[r - 1]!)), ROLE.get(low(words[r]!))].filter(Boolean).join(' ');
}

/**
 * A position with a core (coreTitle), without technology and architecture words after its core, in brackets or after a dash, comma or colon: there they
 * are the area, not the role ("Project Manager (Change & Technology Governance)"; the user, 2026-12-27). Engineering and a CTO stay.
 */
function withoutTechArea(position: string): string {
  const parts = position.split(/(\s+[-–—|]\s+|[,():])/);
  const core = parts.findIndex((p) => coreTitle(p, 0));
  return parts.map((p, k) => (k > core ? p.replace(/\b(?:(?<!\bchief )technolog(?:y|ies)|architect(?:s|ure|ural)?)\b/gi, '') : p)).join('');
}

/**
 * Edits of the first job titles, and of the summary's first words for a technical role (`summaryStart`): AI suffixes when the vacancy is about AI (q4), and the rename
 * to the core of the vacancy's position (coreTitle), or for a template in `technicalTitles` (PMO) the given titles when
 * the role is technical: close to a CTO or an engineering manager or lead, or a technology or architect role (with the technical delivery title when it is about delivery too), else in
 * `deliveryTitle` the given title when the position is about delivery. `skipped` says why the titles were not renamed (shown in the panel).
 */
export function titleEditsFor(
  template: CvTemplate,
  position: string,
  ai: boolean,
  rules = cvRules(),
): {
  edits: { heading: string; style: string; suffixes: string[]; rename: string[]; format?: RunFormat } | null;
  /** For the panel: why the titles were not renamed (an unusual position name). */
  skipped?: string;
  /** For changes.md: what was not done to the titles, and why. */
  why: string[];
  /** For changes.md, next to each title the edit did rename: the rule that renamed it. */
  reason?: string;
  /** The summary's first words to replace: a technical role. */
  summaryStart?: { from: string; to: string };
} {
  const why: string[] = [];
  const suffixes = ai ? (rules?.aiTitleSuffixes?.[template] ?? []) : [];
  const when = (rules?.aiTitleSuffixesWhen ?? []).map((id) => lineNumber(id) || id).join(', ');
  if (!ai) why.push(tr(`Хвосты не дописаны: вакансия не про AI (пункт ${when}).`, `Suffixes not added: the job is not about AI (line ${when}).`));
  else if (!suffixes.length) why.push(tr('Хвосты не дописаны: в rules/cv-tailoring.json нет aiTitleSuffixes для этого резюме.', 'Suffixes not added: rules/cv-tailoring.json has no aiTitleSuffixes for this resume.'));
  const count = rules?.renameTitles?.[template] ?? 0;
  const delivery = rules?.deliveryTitle?.[template];
  const technical = rules?.technicalTitles?.[template];
  let rename: string[] = [];
  let skipped: string | undefined;
  let reason: string | undefined;
  const matches = (rule?: { when: string }, text = position) => !!rule && !!text && new RegExp(rule.when, 'i').test(text);
  const isDelivery = matches(delivery);
  const core = count && position ? coreTitle(position, 0) : null;
  const isTechnical = matches(technical, core ? withoutTechArea(position) : position);
  const summaryStart = isTechnical && !core ? technical!.summaryStart : undefined;
  // A template that renames to the core of the position (standard) takes the technical titles only when it has no core.
  if (isTechnical && !core) {
    rename = [...technical!.titles];
    if (isDelivery && technical!.delivery) rename[delivery!.index - 1] = technical!.delivery;
    // Names the rules that matched, not what each one changed in a title.
    reason = [tr('техническая роль (CTO, разработка, технологии, архитектура), technicalTitles', 'a technical role (CTO, engineering, technology, architecture), technicalTitles'), isDelivery && technical!.delivery && tr('про delivery, deliveryTitle', 'about delivery, deliveryTitle')].filter(Boolean).join('; ');
  } else if (delivery) {
    if (isDelivery) {
      rename = Array.from({ length: delivery.index }, (_, k) => (k === delivery.index - 1 ? delivery.title : ''));
      reason = tr('должность про delivery, deliveryTitle', 'the position is about delivery, deliveryTitle');
    } else why.push(tr(`Названия не переименованы: должность ${q(position)} не про delivery (deliveryTitle).`, `Titles not renamed: the position ${q(position)} is not about delivery (deliveryTitle).`));
  } else if (!count) why.push(tr('Названия не переименованы: для этого резюме переименование не задано (renameTitles).', 'Titles not renamed: no renaming is set for this resume (renameTitles).'));
  else if (!position) why.push(tr('Названия не переименованы: в вакансии нет названия должности.', 'Titles not renamed: the vacancy has no position name.'));
  else if (!core) {
    skipped = tr(
      `Названия позиций в опыте не менял: в должности ${q(position)} нет ядра вида [Technical/IT] Project/Program/Product/Delivery/Release/Account/Integration/Operations Manager/Lead.`,
      `Job titles in the experience left as they are: the position ${q(position)} has no core like [Technical/IT] Project/Program/Product/Delivery/Release/Account/Integration/Operations Manager/Lead.`,
    );
    why.push(skipped);
  } else {
    rename = Array.from({ length: count }, (_, i) => coreTitle(position, i, isTechnical)!);
    reason = tr(`ядро должности из вакансии${isTechnical ? '; роль техническая, technicalTitles' : ''}`, `the core of the vacancy position${isTechnical ? '; a technical role, technicalTitles' : ''}`);
  }
  if (!suffixes.length && !rename.length) return { edits: null, skipped, why, summaryStart };
  return {
    edits: { heading: rules?.experienceHeading ?? 'Experience', style: rules?.positionTitleStyle ?? 'Heading2', suffixes, rename, format: rules?.aiTitleSuffixFormat },
    skipped,
    why,
    reason,
    summaryStart,
  };
}

const industryLabel = (id: string | null): string => (id ? shortLabel(id) : tr('другая', 'other'));

function changesReport(c: {
  master: string;
  template: CvTemplate;
  position: string;
  keywords: number;
  min: number;
  /** The specific keywords the resume lacks (step E); an older session has no list. */
  missing?: string[];
  /** The model's reason why the resume needs no Position section (step E), when it said so. */
  notNeeded?: string;
  tailored: TailorResult;
  lookingFor: string;
  industry: { industry: string | null; reason: string };
  titlesWhy: string[];
  titlesReason?: string;
  /** The line of the strength that asked for the title suffixes. */
  suffixLine: string;
  bold: ReturnType<typeof boldFor>;
  /** The template is the user's choice. */
  chosen: boolean;
}): string {
  const lines = [
    tr('# Правки резюме', '# Resume changes'),
    '',
    `${tr('Создано', 'Created')}: ${new Date().toLocaleString(locale())}`,
    tr(
      `Мастер-резюме: ${path.basename(c.master)} (шаблон ${templateLabel(c.template)}, ${c.chosen ? 'выбран вручную' : `по ответу в пункте ${templateLine()}`})`,
      `Master resume: ${path.basename(c.master)} (${templateLabel(c.template)} template, ${c.chosen ? 'chosen by hand' : `from the answer in line ${templateLine()}`})`,
    ),
    tr(
      'В Word правки видны как исправления (вкладка «Рецензирование», автор JobPanic): их можно принять или отклонить по одной.',
      'In Word the edits are tracked changes (Review tab, author JobPanic): accept or reject them one by one.',
    ),
    '',
    tr('## Заголовок', '## Header'),
    '',
    c.tailored.header
      ? tr(
          `Было: ${c.tailored.header.before}\nСтало: ${c.tailored.header.after}\nПочему: заголовок повторяет должность из вакансии, сокращённую до стандартной (без команды, продукта, кодов и пометок); введённая вами остаётся как есть.`,
          `Before: ${c.tailored.header.before}\nAfter: ${c.tailored.header.after}\nWhy: the header repeats the vacancy's position, cut to its standard name (without the team, the product, codes and markers); one you typed stays as it is.`,
        )
      : c.tailored.headerProblem
        ? `${tr('Не удалось', 'Failed')}: ${c.tailored.headerProblem}.`
        : tr(`Без изменений: в заголовке уже «${c.position}» или строка с «|» не найдена.`, `Unchanged: the header already has “${c.position}”, or no line with “|” was found.`),
    '',
    tr('## Раздел Position', '## Position section'),
    '',
  ];
  const notNeeded = !c.missing && c.notNeeded != null;
  const why = c.missing
    ? tr(`специфических слов вакансии, которых нет в резюме: ${c.missing.length}, нужно больше ${c.min}${c.missing.length ? `; это ${c.missing.join(', ')}` : ''}`, `specific keywords of the vacancy the resume lacks: ${c.missing.length}, more than ${c.min} needed${c.missing.length ? `; they are ${c.missing.join(', ')}` : ''}`)
    : notNeeded
    ? tr(`резюме и так покрывает ключевые слова: ${c.notNeeded}`, `the resume already covers the keywords: ${c.notNeeded}`)
    : tr(`ключевых слов из вакансии: ${c.keywords}, порог: ${c.min}`, `keywords from the vacancy: ${c.keywords}, threshold: ${c.min}`);
  const few = notNeeded ? tr('не нужен', 'not needed') : tr('ключевых слов мало', 'too few keywords');
  if (c.tailored.position === 'added') lines.push(tr(`Добавлен (${why}). Текст:`, `Added (${why}). Text:`), '', c.lookingFor);
  else if (c.tailored.position === 'updated') lines.push(tr(`Текст заменён на текст под эту вакансию (${why}):`, `Text replaced with one for this vacancy (${why}):`), '', c.lookingFor);
  else if (c.tailored.position === 'removed')
    lines.push(tr(`Удалён: ${few} (${why}), а в мастере был раздел от другой вакансии.`, `Removed: ${few} (${why}), and the master had a section from another vacancy.`));
  else lines.push(tr(`Не добавлен: ${few} (${why}).`, `Not added: ${few} (${why}).`));
  lines.push('', '## Summary', '');
  const area = `${industryLabel(c.industry.industry)} (${c.industry.reason})`;
  if (c.tailored.summary)
    lines.push(tr(`Отрасль вакансии: ${area}. В конец фразы про экспертизу вставлено: «${c.tailored.summary.after}».`, `Industry: ${area}. Inserted at the end of the expertise phrase: “${c.tailored.summary.after}”.`));
  else if (c.tailored.summaryProblem) lines.push(tr(`Отрасль вакансии: ${area}. Не удалось: ${c.tailored.summaryProblem}.`, `Industry: ${area}. Failed: ${c.tailored.summaryProblem}.`));
  else lines.push(tr(`Отрасль не дописана (отрасль вакансии: ${area}).`, `No industry added (industry: ${area}).`));
  const start = c.tailored.summaryStart;
  if (start) lines.push(tr(`Начало: «${start.before}» → «${start.after}», потому что роль техническая (technicalTitles).`, `The start: “${start.before}” → “${start.after}”, because the role is technical (technicalTitles).`));
  if (c.tailored.summaryStartProblem) lines.push(tr(`Начало не заменено: ${c.tailored.summaryStartProblem}.`, `The start not replaced: ${c.tailored.summaryStartProblem}.`));
  lines.push('', tr('## Названия позиций', '## Job titles'), '');
  for (const t of c.tailored.titles) {
    const what = [
      t.renamed && `${q(t.title)} → ${q(t.renamed)}${c.titlesReason ? ` (${c.titlesReason})` : ''}`,
      t.suffix && tr(`дописано «${t.suffix.replace(/^,\s*/, '')}», потому что вакансия про AI (пункт ${c.suffixLine})`, `added “${t.suffix.replace(/^,\s*/, '')}” because the job is about AI (line ${c.suffixLine})`),
    ].filter(Boolean);
    lines.push(`${tr('Позиция', 'Job')} ${t.index}: ${what.join('; ')}.`);
  }
  lines.push(...c.titlesWhy);
  if (c.tailored.titlesProblem)
    lines.push(tr(`Не всё получилось: ${c.tailored.titlesProblem}. Проверьте резюме и rules/cv-tailoring.json.`, `Not everything worked: ${c.tailored.titlesProblem}. Check the resume and rules/cv-tailoring.json.`));
  if (!c.tailored.titles.length && !c.tailored.titlesProblem)
    lines.push(tr('Без изменений.', 'Unchanged.'));
  const { done, missing } = c.tailored.bold;
  lines.push('', tr('## Жирным', '## In bold'), '');
  const quality = (phrase: string) => c.bold.items.find((x) => x.phrase === phrase)?.quality;
  if (done.length) {
    lines.push(
      c.bold.byModel
        ? tr('Что для этой вакансии важнее всего, по оценке модели, от главного:', 'What matters most to this vacancy, as the model judged, the main first:')
        : tr('По темам вакансии из boldThemes, от главной (оценки модели для этого резюме нет: анализ старый или шаблон выбран вручную):', "By the vacancy's themes of boldThemes, the main first (no judgement of the model for this resume: an older analysis, or the template was chosen by hand):"),
      '',
      ...done.map((p, i) => `${i + 1}. ${q(p)}: ${quality(p)}`),
    );
  } else lines.push(tr('Ничего не выделено.', 'Nothing made bold.'));
  if (missing.length) lines.push('', tr(`Не выделено, такого текста в резюме нет или его нельзя тронуть: ${missing.map(q).join(', ')}.`, `Not in bold, the resume has no such text or it cannot be touched: ${missing.map(q).join(', ')}.`));
  return lines.join('\n') + '\n';
}