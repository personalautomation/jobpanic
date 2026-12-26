// What the log of times says (shared/perf.ts, <root>/logs/perf.jsonl): `npm run perf` for the last 7 days,
// (with the problems of those days, logs/problems.json) `npm run perf -- 1` for one day, `npm run perf -- 7 wait` for one kind. ms; the parts are averages.
import fs from 'node:fs';
import path from 'node:path';
import { type Timing, isTiming, summarize } from '../../shared/perf.ts';
import { isProblem, problemLine } from '../../shared/problems.ts';
import { rootPathOf } from '../src/routes/common.ts';
import { savedSettings } from '../src/saved-settings.ts';

const days = Number(process.argv[2] ?? 7);
const only = process.argv[3];
if (!(days > 0)) throw new Error('usage: npm run perf -- [days] [kind]');
const since = new Date(Date.now() - days * 86_400_000).toISOString();
const logs = path.join(rootPathOf(savedSettings() ?? {}), 'logs');
const list: Timing[] = ['perf.old.jsonl', 'perf.jsonl']
  .map((f) => path.join(logs, f))
  .filter((f) => fs.existsSync(f))
  .flatMap((f) => fs.readFileSync(f, 'utf8').split('\n'))
  .flatMap((line) => {
    try {
      const t: unknown = JSON.parse(line);
      return isTiming(t) && t.at >= since && (!only || t.kind === only) ? [t] : [];
    } catch {
      return []; // the empty last line, or one cut off
    }
  });

const pad = (v: string | number, n: number) => String(v).padStart(n);
const partsOf = (p: Record<string, number> = {}) => Object.entries(p).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(', ');
console.log(`${logs}: ${list.length} entries in ${days} day(s)`);
for (const [kind, ts] of Map.groupBy(list, (t) => t.kind)) {
  console.log(`\n== ${kind}\n${pad('count', 6)}${pad('failed', 7)}${pad('median', 9)}${pad('p90', 9)}${pad('max', 9)}${pad('total', 10)}  what`);
  for (const s of summarize(ts).slice(0, 25))
    console.log(`${pad(s.count, 6)}${pad(s.failed, 7)}${pad(s.median, 9)}${pad(s.p90, 9)}${pad(s.max, 9)}${pad(s.total, 10)}  ${s.where}: ${s.what}${Object.keys(s.parts).length ? ` (${partsOf(s.parts)})` : ''}`);
}
console.log('\n== the longest');
for (const t of [...list].sort((a, b) => b.ms - a.ms).slice(0, 20))
  console.log(`${t.at}${pad(t.ms, 9)}  ${t.kind} ${t.where}: ${t.what}${t.failed ? ' FAILED' : ''}${t.parts ? ` (${partsOf(t.parts)})` : ''}${t.during ? ` during ${t.during.join(', ')}` : ''}`);

const file = path.join(logs, 'problems.json');
const saved = fs.existsSync(file) ? (JSON.parse(fs.readFileSync(file, 'utf8')) as { problems: unknown[] }).problems.filter(isProblem) : [];
const problems = saved.filter((p) => p.lastAt >= since && !p.expected).sort((a, b) => b.count - a.count);
console.log(`\n== problems: ${problems.length}`);
for (const p of problems.slice(0, 20)) console.log(`${pad(p.count, 6)}  ${p.lastAt}  ${problemLine(p)}`);
