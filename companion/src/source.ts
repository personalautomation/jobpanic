// Finding the original posting of a vacancy. The extension runs the search (extension/lib/source.ts) and
// verifies the candidates in real tabs; here is only what it cannot do: the web search on the subscription, and
// Workday boards that refused the browser.
import { spawn } from 'node:child_process';
import { type BoardRef, type SourceResult, WEB_SCHEMA, WEB_SYSTEM, type WebAnswer, type WebSearch, type WebVacancy, webPrompt, webSearch } from '../../shared/source.ts';
import { once } from '../../shared/once.ts';
import { errorText } from '../../shared/problems.ts';
import { workdayRequest } from '../../shared/workday.ts';
import { timed } from './perf.ts';
import { type LlmSettings, runStructured } from './llm.ts';
import { findSession } from './vacancy-match.ts';
import { sessionDoc, setSessionDoc } from './session-docs.ts';

/** POST JSON with curl (for hosts that reject Node's fetch). */
function curlJson(url: string, body: unknown, timeoutS = 10): Promise<any | null> {
  return new Promise((resolve) => {
    const child = spawn('curl', ['-s', '-m', String(timeoutS), '-X', 'POST', url, '-H', 'content-type: application/json', '-H', 'accept: application/json', '--data-binary', '@-']);
    let out = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (d) => (out += d));
    child.on('close', () => {
      try {
        resolve(JSON.parse(out));
      } catch {
        resolve(null);
      }
    });
    child.on('error', () => resolve(null));
    child.stdin.on('error', () => {}); // curl gone or done before reading: its exit says so
    child.stdin.end(JSON.stringify(body));
  });
}

/** Workday answers Node's fetch with 429; curl gets through. */
export async function workdayJobs(board: BoardRef, title: string): Promise<{ title: string; url: string }[]> {
  const r = workdayRequest(board, title);
  return (r && r.read(await timed('Workday', () => curlJson(r.url, r.body)))) ?? [];
}

/** Step 3: web search by Claude. Costs tokens (and paid searches on the API), so it runs last. */
export async function webCandidates(s: LlmSettings, v: WebVacancy): Promise<WebSearch> {
  return webSearch(await runStructured<WebAnswer>(s, WEB_SYSTEM, webPrompt(v), WEB_SCHEMA, { web: true, effort: 'low', timeoutMs: 240_000 }));
}

export const saveWeb = (dir: string, { candidates, companyWebsite, costUsd, raw }: WebSearch) => setSessionDoc(dir, 'source-web.json', { candidates, companyWebsite, costUsd, raw });

/**
 * One paid search per analysis, whoever asks and however often (its answer may have been lost): the one on its
 * way, else the one saved in its session, else a new one. By the stable id, and the session is looked for again
 * at the end: the analysis may be saved while the search is on its way. One that ends before that is not kept
 * (rare: the API refused only the browser's web search, and the analysis still waits in the extension).
 */
export const searchOnce = (sessionsDir: string, id: string, search: () => Promise<WebSearch>): Promise<WebSearch> =>
  once(['web', id], async () => {
    const dir = findSession(sessionsDir, id);
    const saved = dir ? sessionDoc<WebSearch>(dir, 'source-web.json') : undefined;
    if (Array.isArray(saved?.candidates)) return saved;
    const w = await search();
    try {
      const dir = findSession(sessionsDir, id);
      if (dir) saveWeb(dir, w);
      else console.error(`web search of ${id} not saved: no such session`);
    } catch (e) {
      console.error(`web search of ${id} not saved: ${errorText(e)}`);
    }
    return w;
  });

export const readSource = (sessionDir: string): SourceResult | null => sessionDoc<SourceResult>(sessionDir, 'source.json') ?? null;
export const saveSource = (sessionDir: string, r: SourceResult) => setSessionDoc(sessionDir, 'source.json', r);
