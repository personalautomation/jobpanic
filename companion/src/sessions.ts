import { type UserConfig, config } from '../../shared/config.ts';
import { configFile } from './user-config.ts';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { PostProcessed } from '../../shared/analysis.ts';
import { RULES_DIR, WIN_HOME, ruleFile, toWindowsPath } from './config.ts';
import { type PageCapture, type Rules, isLocalRule } from '../../shared/prompt.ts';
import { tr } from '../../shared/i18n.ts';
import { setSessionText, vacancyMd } from './vacancy-match.ts';

export interface SessionMeta {
  id: string;
  createdAt: string;
  url: string;
  title: string;
  company: string;
  provider: string;
  model: string;
  /** Effort from the settings (older sessions lack it). */
  effort?: string;
  /** The model call only; every step of the request is in timings.json. */
  durationMs: number;
  status: 'ok' | 'error';
  template?: string;
  error?: string;
  /** This session analyses the original posting found from that (aggregator) session. */
  sourceOf?: string;
  /** USD of the analysis call (claude -p: its API-equivalent estimate). */
  costUsd?: number;
  /** The extension made this analysis itself; its id there, so that sending it twice saves it once. */
  clientId?: string;
  /** Made ahead for the Hirify queue (hirify-prepare.ts): off the dashboard until shown (shown.json). */
  ahead?: boolean;
  /** The fingerprint of what the model got besides the vacancy (`promptPrint`): another one now means the prompt changed. */
  prompt?: string;
  /** The companion's code it was made with, for the record. */
  commit?: string;
}

interface SessionInput {
  sessionsDir: string;
  page: PageCapture;
  system: string;
  user: string;
  provider: string;
  model: string;
  effort?: string;
  durationMs: number;
  raw?: unknown;
  processed?: PostProcessed;
  report?: string;
  error?: string;
  sourceOf?: string;
  costUsd?: number | null;
  clientId?: string;
  /** When the analysis was made (default: now). */
  at?: Date;
  /** The rules the prompt was built from (with the resumes, resumes.md): written into rules-snapshot over the files on the disk. */
  rules?: Rules;
  /** The configuration the prompt was built from (a handoff's), else the one in effect: rules-snapshot/config.json. */
  config?: UserConfig;
  ahead?: boolean;
  prompt?: string;
  commit?: string;
}

function slug(s: string, max = 40): string {
  return (
    s
      .normalize('NFKD')
      .replace(/[^\w\s-]/g, '')
      .trim()
      .replace(/[\s_-]+/g, '-')
      .slice(0, max)
      .replace(/-+$/, '') || 'na'
  );
}

export function stamp(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

/**
 * Writes one folder per analysis: everything needed to explain it later or to improve the prompts.
 * meta.json is written last and appears whole: it marks a complete session. Every reader (the repeats, the history, sessionDir)
 * skips a folder without it, so an analysis only half written is not taken for a saved one.
 */
export function saveSession(i: SessionInput): { id: string; dir: string } {
  const now = i.at ?? new Date();
  const company = i.processed?.result.vacancy.company || i.page.company;
  const title = i.processed?.result.vacancy.title || i.page.title || i.page.pageTitle;
  // Two analyses finishing in the same second must not share a folder. One half written before is written over.
  const base = `${stamp(now)}_${slug(company, 30)}_${slug(title)}`;
  let id = base;
  for (let n = 2; fs.existsSync(path.join(i.sessionsDir, id, 'meta.json')); n++) id = `${base}_${n}`;
  const dir = path.join(i.sessionsDir, id);
  fs.mkdirSync(path.join(dir, 'rules-snapshot'), { recursive: true });

  const meta: SessionMeta = {
    id,
    createdAt: now.toISOString(),
    url: i.page.url,
    title,
    company,
    provider: i.provider,
    model: i.model,
    effort: i.effort,
    durationMs: i.durationMs,
    status: i.error ? 'error' : 'ok',
    template: i.processed?.template,
    error: i.error,
    sourceOf: i.sourceOf,
    costUsd: i.costUsd ?? undefined,
    clientId: i.clientId,
    ...(i.ahead && { ahead: true }),
    prompt: i.prompt,
    commit: i.commit,
  };
  const w = (f: string, data: string) => fs.writeFileSync(path.join(dir, f), data);
  // The page as captured, to see why the text came out as it did.
  if (i.page.html) w('page.html', i.page.html); // already stripped of scripts, styles, JSON blobs and capped in the page
  setSessionText(dir, vacancyMd({ ...i.page, title, company })); // in the database: a chat in Claude gets the file at its click
  w('prompt-system.md', i.system);
  w('prompt-user.md', i.user);
  if (i.raw !== undefined) w('response.json', JSON.stringify(i.raw, null, 2));
  if (i.processed) w('result.json', JSON.stringify(i.processed, null, 2));
  if (i.report) w('report.md', i.report + '\n');
  if (i.error) w('error.txt', i.error);
  // The rules in effect, under their plain names (a .local file in place of the example).
  for (const f of fs.readdirSync(RULES_DIR)) if (!isLocalRule(f)) fs.copyFileSync(ruleFile(f), path.join(dir, 'rules-snapshot', f));
  for (const [f, text] of Object.entries(i.rules ?? {})) w(path.join('rules-snapshot', f), text);
  // The configuration in effect: the profile, the fit rules and each question's rule are there (docs/config.md).
  w(path.join('rules-snapshot', 'config.json'), JSON.stringify(i.config ?? config(), null, 2));
  w('CLAUDE.md', sessionInstructions(dir));
  // Last and at once, see above.
  w('meta.json.tmp', JSON.stringify(meta, null, 2));
  fs.renameSync(path.join(dir, 'meta.json.tmp'), path.join(dir, 'meta.json'));
  return { id, dir };
}

/** Where the time of one analysis went, in the companion (timings.json of the session). */
interface Timings {
  /** Looking for repeats before the model call. */
  matchBeforeMs: number;
  /** The model call. */
  modelMs: number;
  /** Processing the answer, writing the session, joining its vacancy folder. */
  saveMs: number;
  /** Looking for repeats and the vacancy folder again, for the panel. */
  matchAfterMs: number;
  totalMs: number;
}

/** Best effort: the analysis is paid and saved already. */
export function saveTimings(dir: string, t: Timings): void {
  try {
    fs.writeFileSync(path.join(dir, 'timings.json'), JSON.stringify(t, null, 2));
  } catch (e) {
    console.warn(`timings of ${path.basename(dir)} not saved:`, e);
  }
}

/** Claude Code keeps a folder's chats in <home>/.claude/projects/<path with non-alphanumerics as "-">/. */
export const chatsDir = (home: string, folder: string) => path.join(home, '.claude', 'projects', folder.replace(/[^a-zA-Z0-9]/g, '-'));

export function sessionInstructions(dir: string): string {
  return `# Разбор анализа вакансии

Эта папка — одна сессия анализа вакансии расширением JobPanic. Пользователь продолжает здесь
диалог, чтобы спросить, почему анализ дал такие ответы, и чтобы улучшать промпты.

Файлы:
- report.md — отчёт, который пользователь видел в панели Chrome.
- result.json — ответ модели после обработки кодом (ответы, уверенность, цитаты, ключевые слова шага A, текст B, предупреждения).
- prompt-user.md — текст вакансии, снятый со страницы, ровно как ушёл модели; prompt-system.md — остальной промпт.
- response.json — сырой ответ провайдера; meta.json — провайдер, модель, effort, время ответа модели; timings.json — время этапов (если есть).
- chat.md — чат пользователя об этом анализе в браузере, если был (модель там правил не меняла, только предлагала правки).
- rules-snapshot/ — правила на момент анализа, с config.json (конфигурация пользователя). Действующие правила (их и правим): ${toWindowsPath(RULES_DIR)}
  (из Ubuntu тот же путь: ${RULES_DIR}). Если рядом с файлом есть его копия X.local.md (или .json), действует и правится она.
  Профиль кандидата, правила «моё ли» (fit) и правило каждого вопроса (фильтры, сильные стороны, выбор резюме, красные флаги,
  уникальное, скоринг) — в конфигурации пользователя: ${toWindowsPath(configFile())} (из Ubuntu: ${configFile()}); правим её
  (поле rule вопроса, profile, fit, score) и меняем в ней changedAt на текущее время, иначе браузер перезапишет её своей копией.
  В rules/questions.md только общая часть и места вопросов ({{filters}} и т.п.).

Прошлые чаты по этой папке хранятся как *.jsonl:
- в Claude для Windows: ${toWindowsPath(chatsDir(WIN_HOME, toWindowsPath(dir)))} (из Ubuntu: ${chatsDir(WIN_HOME, toWindowsPath(dir))})
- в терминале Ubuntu: ${chatsDir(os.homedir(), dir)} (из Windows: ${toWindowsPath(chatsDir(os.homedir(), dir))})
Файл самого этого чата (самый свежий в папке приложения, где он идёт) — не прошлый чат.

В начале разговора (твоих ответов в нём ещё нет): прочитай report.md, result.json, prompt-user.md (если есть), а также feedback.md и chat.md (если
есть). Сначала посмотри список файлов в папке. Читай каждый файл отдельно инструментом Read, не объединяй их в одной
команде; feedback.md и chat.md — только если они есть. Если вывод обрезан (например, есть метка truncated) или файл
прочитан не до конца, дочитай пропущенное до ответа. Если есть прошлые чаты, прочитай самый свежий из них по времени изменения, в обеих папках, кроме файла этого
чата (файл большой, читай частями: нужны реплики user и assistant), и кратко напомни, на чём остановились; если
прошлых нет, кратко напомни итог анализа. Затем ответь на первое сообщение пользователя, если в нём есть вопрос.
В продолженном разговоре (твои ответы в нём уже есть) этого не повторяй, но проверь, нет ли в другой папке чата
новее этого; если есть, прочитай его и feedback.md и кратко скажи, что там изменилось.
Объясняй ответы по тексту вакансии и правилам, с цитатами. Если ответ неверен из-за правила или промпта,
предложи конкретную правку файла в действующих правилах и вноси её только после согласия пользователя.
Каждый такой разбор записывай в feedback.md в этой папке: вопрос, что было не так, правильный ответ,
какое правило изменено. По этим записям промпты улучшаются дальше.

Путь к папке для Проводника: ${toWindowsPath(dir)}
`;
}

/** The newest `limit` sessions for History; one made ahead for the Hirify queue and not shown yet is not one of them. */
export function listSessions(sessionsDir: string, limit = 50): SessionMeta[] {
  if (!fs.existsSync(sessionsDir)) return [];
  const out: SessionMeta[] = [];
  for (const d of fs.readdirSync(sessionsDir).sort().reverse()) {
    if (out.length >= limit) break;
    try {
      const meta = JSON.parse(fs.readFileSync(path.join(sessionsDir, d, 'meta.json'), 'utf8')) as SessionMeta;
      if (!meta.ahead || shownAt(path.join(sessionsDir, d))) out.push(meta);
    } catch {}
  }
  return out;
}

/**
 * When the analysis was shown to the user (the Hirify window: one made ahead comes to the dashboard then). Its own file:
 * meta.json never changes once saved (vacancy-match.ts keeps it in memory).
 */
export const SHOWN_FILE = 'shown.json';
/** Found ones only (written once, never changed): every /memory asks of each analysis made ahead. */
const shownKnown = new Map<string, string>();
export function shownAt(dir: string): string | undefined {
  if (shownKnown.has(dir)) return shownKnown.get(dir);
  try {
    const at = (JSON.parse(fs.readFileSync(path.join(dir, SHOWN_FILE), 'utf8')) as { at?: string }).at;
    if (at) shownKnown.set(dir, at);
    return at;
  } catch {
    return undefined;
  }
}
/** The first time only. */
export function markShown(dir: string, at = new Date()): string {
  const had = shownAt(dir);
  if (had) return had;
  fs.writeFileSync(path.join(dir, SHOWN_FILE), JSON.stringify({ at: at.toISOString() }, null, 2));
  return at.toISOString();
}

/** Safe as a folder name in the sessions folder. */
export const isSessionId = (id: string): boolean => /^\w[\w.-]*$/.test(id);

export function sessionDir(sessionsDir: string, id: string): string {
  if (!isSessionId(id)) throw new Error(tr('Некорректный id сессии.', 'Invalid session id.'));
  const dir = path.join(sessionsDir, id);
  if (!fs.existsSync(path.join(dir, 'meta.json'))) throw new Error(tr('Сессия не найдена.', 'Session not found.'));
  return dir;
}
