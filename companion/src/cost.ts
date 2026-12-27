import fs from 'node:fs';
import path from 'node:path';
import { rawCost, sumCosts } from '../../shared/price.ts';
import { allMetas, sessionDoc, setSessionDoc } from './session-docs.ts';
import { isMissing, readDoc, store, write, writeDoc } from './store.ts';

/** What the files of an analysis cost, in the database so that pricing them all reads no file: its chat in the browser
 * (chat.json), and the call itself when its meta has no price (made before prices were counted). */
interface FileCosts { analysis?: number | null; chat?: number | null }

type Turns = { costUsd: number | null }[];
const chatCost = (turns: Turns) => sumCosts(turns.map((t) => t.costUsd));

/** After the chat was written. */
export const setChatCost = (dir: string, turns: Turns): void =>
  setSessionDoc(dir, 'cost.json', { ...sessionDoc<FileCosts>(dir, 'cost.json'), chat: chatCost(turns) });

/**
 * What each saved analysis cost: the call, the web search for its original posting and the chat in the browser. Null when any
 * part is unknown (a model missing from PRICES, a failed call without a response). From the database alone.
 */
export function sessionCosts(metas = allMetas()): Map<string, number | null> {
  const files = new Map<string, FileCosts>();
  const web = new Map<string, number | null>();
  // The search's answer is big: only its price, and the answer itself where it has none.
  const rows = store()
    .prepare("SELECT session_id AS id, name, iif(name = 'cost.json' OR json_extract(body, '$.costUsd') IS NULL, body, NULL) AS body, json_extract(body, '$.costUsd') AS usd FROM session_doc WHERE name IN ('cost.json', 'source-web.json')")
    .all() as { id: string; name: string; body: string | null; usd: number | null }[];
  for (const r of rows) {
    if (r.name === 'cost.json') files.set(r.id, JSON.parse(r.body!));
    else web.set(r.id, r.usd ?? rawCost(JSON.parse(r.body!).raw));
  }
  return new Map(metas.map((m) => {
    const f = files.get(m.id);
    return [m.id, sumCosts([m.costUsd ?? f?.analysis ?? null, web.has(m.id) ? web.get(m.id)! : 0, f?.chat === undefined ? 0 : f.chat])];
  }));
}

const READ = 'file-costs-read';
/** Once, at the start: the costs of the analyses and chats saved before they were kept in the database. Reads thousands of files of the slow disk, some at a time, without holding up the requests. */
export async function readFileCosts(sessionsDir: string): Promise<void> {
  if (readDoc(READ)) return;
  const json = async (id: string, file: string): Promise<any> => {
    try {
      return JSON.parse(await fs.promises.readFile(path.join(sessionsDir, id, file), 'utf8'));
    } catch (e) {
      if (isMissing(e) || e instanceof SyntaxError) return undefined;
      throw e; // the disk away: again at the next start
    }
  };
  const metas = allMetas();
  const found: [string, FileCosts][] = [];
  for (let i = 0; i < metas.length; i += 16)
    await Promise.all(metas.slice(i, i + 16).map(async ({ id, costUsd }) => {
      const turns = (await json(id, 'chat.json'))?.turns as Turns | undefined;
      const analysis = costUsd == null ? rawCost(await json(id, 'response.json')) : undefined;
      if (turns || analysis != null) found.push([id, { analysis, chat: turns && chatCost(turns) }]);
    }));
  write(() => {
    // A chat saved meanwhile has its price already.
    for (const [id, costs] of found) if (sessionDoc(id, 'meta.json')) setSessionDoc(id, 'cost.json', { ...costs, ...sessionDoc<FileCosts>(id, 'cost.json') });
    writeDoc(READ, true);
  });
}
