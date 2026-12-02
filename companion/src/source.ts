// Finding the original posting of a vacancy. The extension runs the search (extension/lib/source.ts) and
// verifies the candidates in real tabs; here is only what it cannot do: the web search on the subscription, and
// Workday boards that refused the browser.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { type BoardRef, type SourceResult, WEB_SCHEMA, WEB_SYSTEM, type WebAnswer, type WebSearch, type WebVacancy, webPrompt, webSearch } from '../../shared/source.ts';
import { once } from '../../shared/once.ts';
import { errorText } from '../../shared/problems.ts';
import { workdayRequest } from '../../shared/workday.ts';
import { type LlmSettings, runStructured } from './llm.ts';
import { findSession, isMissing } from './vacancy-match.ts';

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
  return (r && r.read(await curlJson(r.url, r.body))) ?? [];
}

/** Step 3: web search by Claude. Costs tokens (and paid searches on the API), so it runs last. */
export async function webCandidates(s: LlmSettings, v: WebVacancy): Promise<WebSearch> {
  return webSearch(await runStructured<WebAnswer>(s, WEB_SYSTEM, webPrompt(v), WEB_SCHEMA, { web: true, effort: 'low', timeoutMs: 240_000 }));
}

const webFile = (dir: string) => path.join(dir, 'source-web.json');

export const saveWeb = (dir: string, { candidates, companyWebsite, costUsd, raw }: WebSearch) =>
  fs.writeFileSync(webFile(dir), JSON.stringify({ candidates, companyWebsite, costUsd, raw }, null, 2));

/**
 * One paid search per analysis, whoever asks and however often (its answer may have been lost): the one on its
 * way, else the one saved in its session, else a new one. By the stable id, and the session is looked for again
 * at the end: the analysis may be saved while the search is on its way. One that ends before that is not kept
 * (rare: the API refused only the browser's web search, and the analysis still waits in the extension).
 */
export const searchOnce = (sessionsDir: string, id: string, search: () => Promise<WebSearch>): Promise<WebSearch> =>
  once(['web', id], async () => {
    try {
      const dir = findSession(sessionsDir, id);
      const saved: WebSearch | null = dir && JSON.parse(fs.readFileSync(webFile(dir), 'utf8'));
      if (Array.isArray(saved?.candidates)) return saved;
    } catch (e) {
      if (!isMissing(e)) console.error(`could not look for a saved web search of ${id}, searching: ${errorText(e)}`);
    }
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

export function readSource(sessionDir: string): SourceResult | null {
  try {
    return JSON.parse(fs.readFileSync(path.join(sessionDir, 'source.json'), 'utf8'));
  } catch {
    return null;
  }
}

export function saveSource(sessionDir: string, r: SourceResult): void {
  fs.writeFileSync(path.join(sessionDir, 'source.json'), JSON.stringify(r, null, 2) + '\n');
}
