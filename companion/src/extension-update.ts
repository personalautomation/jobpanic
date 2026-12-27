// A new build of the extension waits beside the one Chrome runs (<root>\extension-next, extension/scripts/copy-win.sh), so
// a build disturbs nothing at work; it takes its place only when the extension is about to reload (extension/lib/update.ts).
import fs from 'node:fs';
import path from 'node:path';
import type { Hono } from 'hono';
import { type Folders, rootPathOf } from './routes/common.ts';

const readBuild = (dir: string): { buildId: string } | null => {
  try {
    return JSON.parse(fs.readFileSync(path.join(dir, 'build.json'), 'utf8'));
  } catch {
    return null; // no such build
  }
};

/** The newer build (the ids are times) waiting for the extension that runs `running`; an extension loaded from another folder (tests) has none. */
export function nextBuild(root: string, running: string) {
  const next = readBuild(path.join(root, 'extension-next'));
  return next && next.buildId > running && readBuild(path.join(root, 'extension'))?.buildId === running ? next : null;
}

/** False: nothing waits. build.json goes last, so a copy cut off is offered and made again. */
export function applyNext(root: string, running: string): boolean {
  if (!nextBuild(root, running)) return false;
  const [from, to] = [path.join(root, 'extension-next'), path.join(root, 'extension')];
  const mark = path.join(from, 'build.json');
  fs.cpSync(from, to, { recursive: true, filter: (f) => f !== mark });
  for (const f of fs.readdirSync(to, { recursive: true }) as string[])
    if (!fs.existsSync(path.join(from, f))) fs.rmSync(path.join(to, f), { recursive: true, force: true });
  fs.copyFileSync(mark, path.join(to, 'build.json'));
  fs.rmSync(from, { recursive: true, force: true });
  return true;
}

export function extensionUpdateRoutes(app: Hono): void {
  type Body = Folders & { build: string };
  app.post('/extension/next', async (c) => {
    const b = await c.req.json<Body>();
    return c.json({ next: nextBuild(rootPathOf(b), b.build) });
  });
  app.post('/extension/apply', async (c) => {
    const b = await c.req.json<Body>();
    return c.json({ applied: applyNext(rootPathOf(b), b.build) });
  });
}
