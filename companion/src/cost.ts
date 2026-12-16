import fs from 'node:fs';
import path from 'node:path';
import { rawCost, sumCosts } from '../../shared/price.ts';
import { sessionDoc } from './session-docs.ts';

function readJson(file: string): any {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return undefined;
  }
}

/**
 * What one session cost: the analysis, the web search for its original posting and the chat in the browser. The saved costUsd
 * (summed over every round of the call) wins; sessions saved before it are priced from the raw response.
 * Null when any part is unknown (a model missing from PRICES, a failed call without a response).
 */
export function sessionCost(dir: string, meta: { costUsd?: number } | undefined = sessionDoc(dir, 'meta.json')): number | null {
  const analysis = meta?.costUsd ?? rawCost(readJson(path.join(dir, 'response.json')));
  const web = sessionDoc<{ costUsd?: number; raw?: unknown }>(dir, 'source-web.json');
  const search = web ? (web.costUsd ?? rawCost(web.raw)) : 0;
  const chat: (number | null)[] = (readJson(path.join(dir, 'chat.json'))?.turns ?? []).map((t: { costUsd: number | null }) => t.costUsd);
  return sumCosts([analysis, search, ...chat]);
}
