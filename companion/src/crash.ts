// Why the companion ended: an error nobody caught goes to the problem log before the exit (systemd starts it again); one
// killed (no memory, a kill -9) leaves its last state in a file, which the next start finds and logs.
import fs from 'node:fs';
import path from 'node:path';
import { errorStack, errorText } from '../../shared/problems.ts';
import { activeRoutes, flushPerf, recentWork } from './perf.ts';

/** What the companion was doing, for a problem's entry. */
export interface Ended { what: string; error: string; at?: string; stack?: string; trail: string[] }

interface LastState { boot: string; startedAt: string; aliveAt: string; rssMb: number; routes: string[]; trail: string[] }

const read = (file: string): string => {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return '';
  }
};
const bootId = () => read('/proc/sys/kernel/random/boot_id').trim();

/** The run before, when it was killed. Ubuntu stopped meanwhile (another boot) is no crash. */
export function killedBefore(file: string, boot = bootId()): Ended | undefined {
  let s: LastState;
  try {
    s = JSON.parse(read(file)) as LastState;
  } catch {
    return undefined;
  }
  if (!s || s.boot !== boot || !Array.isArray(s.routes) || !Array.isArray(s.trail)) return undefined;
  return {
    what: 'the companion was killed', at: s.aliveAt, trail: s.trail,
    error: `started ${s.startedAt}, last alive ${s.aliveAt}, memory ${s.rssMb} MB, at work: ${s.routes.join(', ') || 'nothing'}`,
  };
}

/** Only of the code's own mistakes the message is kept: another can quote a letter or the model. */
const causeOf = (e: unknown) =>
  e instanceof TypeError || e instanceof ReferenceError || e instanceof RangeError ? errorText(e) : [(e as Error)?.name, (e as NodeJS.ErrnoException)?.code].filter(Boolean).join(' ') || 'unknown error';

export function watchCrashes(file: string, log: (e: Ended) => void): void {
  const tryLog = (e: Ended) => {
    try {
      log(e);
    } catch {} // the disk away: the journal has it
  };
  const before = killedBefore(file);
  if (before) {
    console.error(`${before.what}: ${before.error}`);
    tryLog(before);
  }
  const startedAt = new Date().toISOString();
  const boot = bootId();
  const alive = () => {
    const state: LastState = { boot, startedAt, aliveAt: new Date().toISOString(), rssMb: Math.round(process.memoryUsage.rss() / 1e6), routes: activeRoutes(), trail: recentWork() };
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, JSON.stringify(state));
    } catch {}
  };
  alive();
  setInterval(alive, 10_000).unref();
  // A promise nobody caught comes here too (Node's default).
  process.on('uncaughtException', (e) => {
    const stack = errorStack(e);
    console.error(`the companion crashed: ${causeOf(e)}${stack ? `\n${stack}` : ''}`);
    tryLog({ what: 'the companion crashed', error: `${causeOf(e)}, at work: ${activeRoutes().join(', ') || 'nothing'}`, stack, trail: recentWork() });
    process.exit(1);
  });
  process.on('exit', () => {
    flushPerf();
    fs.rmSync(file, { force: true });
  });
}
