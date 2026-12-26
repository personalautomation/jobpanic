// Step 2 of the search for the original posting: the company's boards on applicant tracking systems (ATS).
// No model: public APIs, answered within seconds. Runs in the background worker.
import { siteName } from '../../shared/perf.ts';
import { timed } from './perf.ts';
import { titleSimilarity } from '../../shared/similarity.ts';
import type { BoardRef } from '../../shared/source.ts';
import { workdayRequest } from '../../shared/workday.ts';

export interface Candidate {
  url: string;
  title: string;
  method: string;
}

interface Job {
  title: string;
  url: string;
}

const TITLE_MATCH = 0.6;

const fetchTimed = (url: string, init: RequestInit) => timed('step', `site ${siteName(url)}`, () => fetch(url, init));

async function getJson(url: string): Promise<any | null> {
  try {
    const r = await fetchTimed(url, { signal: AbortSignal.timeout(6000), headers: { accept: 'application/json' } });
    return r.ok ? await r.json() : null;
  } catch {
    return null;
  }
}

/** Company name as a lookup key: "Agile Engine, Inc." -> "agile engine". */
function companyKey(company: string): string {
  return company
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\b(inc|llc|ltd|limited|gmbh|ag|s\.?a|s\.?l|b\.?v|plc|corp|corporation|company|co|group|holding|holdings)\b\.?/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Likely board names of a company on ATS platforms: "Agile Engine Inc." -> agileengine, agile-engine, agile. */
function slugGuesses(company: string): string[] {
  const key = companyKey(company).replace(/\b(technologies|technology|labs)\b/g, ' ').trim();
  if (!key) return [];
  const words = key.split(/\s+/);
  return [...new Set([words.join(''), words.join('-'), words[0]!])].filter((x) => x.length >= 2);
}

// Company -> board tables from kalil0321/ats-scrapers (MIT), see public/ats-scrapers/NOTICE.md. Part of the
// build, read once per run of the background worker.
const TABLES = ['ashby', 'greenhouse', 'lever', 'personio', 'recruitee', 'smartrecruiters', 'teamtailor', 'workable', 'workday'];
let index: Promise<Map<string, BoardRef[]>> | undefined;

function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (q) {
      if (ch === '"' && line[i + 1] === '"') (cur += '"'), i++;
      else if (ch === '"') q = false;
      else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') out.push(cur), (cur = '');
    else cur += ch;
  }
  out.push(cur);
  return out;
}

function indexBoards(tables: Record<string, string>): Map<string, BoardRef[]> {
  const out = new Map<string, BoardRef[]>();
  for (const [ats, text] of Object.entries(tables)) {
    const [header, ...rows] = text.split(/\r?\n/);
    const cols = parseCsvLine(header ?? '');
    const [iName, iSlug, iUrl] = ['name', 'slug', 'url'].map((c) => cols.indexOf(c)) as [number, number, number];
    for (const row of rows) {
      if (!row.trim()) continue;
      const c = parseCsvLine(row);
      const key = companyKey(c[iName] ?? '');
      if (!key) continue;
      const ref = { ats, slug: c[iSlug] ?? '', url: c[iUrl] ?? '' };
      const list = out.get(key);
      if (list) list.push(ref);
      else out.set(key, [ref]);
    }
  }
  return out;
}

const loadTables = async () =>
  indexBoards(
    Object.fromEntries(
      await Promise.all(TABLES.map(async (t) => [t, await (await fetch(browser.runtime.getURL(`/ats-scrapers/${t}.csv` as any))).text()] as const)),
    ),
  );

const BOARDS: Record<string, (b: BoardRef) => Promise<Job[]>> = {
  greenhouse: async ({ slug }) =>
    ((await getJson(`https://boards-api.greenhouse.io/v1/boards/${slug}/jobs`))?.jobs ?? []).map((j: any) => ({ title: j.title, url: j.absolute_url })),
  lever: async ({ slug }) =>
    ((await getJson(`https://api.lever.co/v0/postings/${slug}?mode=json`)) ?? []).map?.((j: any) => ({ title: j.text, url: j.hostedUrl })) ?? [],
  ashby: async ({ slug }) =>
    ((await getJson(`https://api.ashbyhq.com/posting-api/job-board/${slug}`))?.jobs ?? []).map((j: any) => ({ title: j.title, url: j.jobUrl })),
  smartrecruiters: async ({ slug }) =>
    ((await getJson(`https://api.smartrecruiters.com/v1/companies/${slug}/postings?limit=100`))?.content ?? []).map((j: any) => ({
      title: j.name,
      url: `https://jobs.smartrecruiters.com/${slug}/${j.id}`,
    })),
  workable: async ({ slug }) =>
    ((await getJson(`https://apply.workable.com/api/v1/widget/accounts/${slug}`))?.jobs ?? []).map((j: any) => ({
      title: j.title,
      url: j.url || `https://apply.workable.com/${slug}/j/${j.shortcode}/`,
    })),
  recruitee: async ({ slug }) =>
    ((await getJson(`https://${slug}.recruitee.com/api/offers`))?.offers ?? []).map((j: any) => ({ title: j.title, url: j.careers_url })),
  personio: async ({ slug }) => {
    const list = await getJson(`https://${slug}.jobs.personio.com/search.json`);
    return (Array.isArray(list) ? list : []).map((j: any) => ({ title: j.name, url: `https://${slug}.jobs.personio.com/job/${j.id}` }));
  },
  teamtailor: async ({ slug }) => {
    try {
      const r = await fetchTimed(`https://${slug}.teamtailor.com/jobs.rss`, { signal: AbortSignal.timeout(6000) });
      if (!r.ok) return [];
      const xml = await r.text();
      return [...xml.matchAll(/<item>[\s\S]*?<title>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/title>[\s\S]*?<link>([\s\S]*?)<\/link>/g)].map((m) => ({
        title: m[1]!.trim(),
        url: m[2]!.trim(),
      }));
    } catch {
      return [];
    }
  },
};

type WorkdaySearch = (boards: BoardRef[], title: string) => Promise<Job[]>;

/** Null when Workday refused or did not answer; an empty list is an answer (no such jobs). */
async function askWorkday(board: BoardRef, title: string): Promise<Job[] | null> {
  const req = workdayRequest(board, title);
  if (!req) return [];
  try {
    const r = await fetchTimed(req.url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify(req.body),
      signal: AbortSignal.timeout(10_000),
    });
    return r.ok ? req.read(await r.json()) : null;
  } catch {
    return null;
  }
}

/**
 * Ordinary requests from the browser: the user's Chrome got all 5 boards tried (2026-12-01), a headless
 * Chromium only 1 (429), so never judge this by a headless test. A refused board is left to the companion.
 */
export async function searchWorkday(boards: BoardRef[], title: string, byCompanion: WorkdaySearch): Promise<Job[]> {
  const answers = await Promise.all(boards.map((b) => askWorkday(b, title)));
  const refused = boards.filter((_, i) => answers[i] === null);
  const rest = refused.length ? await byCompanion(refused, title).catch(() => []) : [];
  return [...answers.flatMap((a) => a ?? []), ...rest];
}

/** Boards without a table entry are guessed by slug on these platforms (fast public APIs). */
const GUESSABLE = ['greenhouse', 'lever', 'ashby', 'smartrecruiters', 'workable'];

/**
 * The company's boards (from the tables, else slug guesses on common platforms): postings with a matching
 * title. `byCompanion` asks the companion about the Workday boards that refused us (no jobs when it is off).
 */
export async function boardCandidates(company: string, title: string, byCompanion: WorkdaySearch): Promise<Candidate[]> {
  index ??= loadTables().catch((e) => {
    index = undefined;
    throw e;
  });
  const known = (await index).get(companyKey(company)) ?? [];
  const refs: BoardRef[] = known.length ? known : slugGuesses(company).flatMap((slug) => GUESSABLE.map((ats) => ({ ats, slug, url: '' })));
  const onWorkday = refs.filter((b) => b.ats === 'workday').slice(0, 5);
  const found = await Promise.all([
    ...refs.filter((b) => BOARDS[b.ats]).map(async (b) => ({ ats: b.ats, jobs: await BOARDS[b.ats]!(b).catch(() => []) })),
    searchWorkday(onWorkday, title, byCompanion).then((jobs) => ({ ats: 'workday', jobs })),
  ]);
  return found
    .flatMap(({ ats, jobs }) =>
      jobs
        .filter((j) => j.url && j.title && titleSimilarity(j.title, title) >= TITLE_MATCH)
        .map((j) => ({ url: j.url, title: j.title, method: `ats:${ats}${known.length ? '' : ':guess'}` })),
    )
    .sort((a, b) => titleSimilarity(b.title, title) - titleSimilarity(a.title, title))
    .filter((c, i, arr) => arr.findIndex((x) => x.url === c.url) === i)
    .slice(0, 5);
}
