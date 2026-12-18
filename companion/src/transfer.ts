// Moving the extension (another folder: Chrome sees another extension, with empty storage): the old one leaves
// everything of its browser storage here, the new one takes it back at its install and it is deleted (docs/config.md).
// On the laptop only, 600, never in the synced root: it holds the API keys.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Hono } from 'hono';
import { tr } from '../../shared/i18n.ts';

const FILE = path.join(os.homedir(), '.config', 'jobpanic', 'browser-backup.json');

export function transferRoutes(app: Hono): void {
  app.post('/browser-backup', async (c) => {
    const text = await c.req.text();
    try {
      JSON.parse(text);
    } catch {
      return c.json({ error: tr('Копия данных расширения не читается.', 'The extension’s data copy cannot be read.') }, 400);
    }
    fs.mkdirSync(path.dirname(FILE), { recursive: true });
    fs.writeFileSync(FILE, text, { mode: 0o600 });
    fs.chmodSync(FILE, 0o600);
    return c.json({ ok: true, bytes: text.length });
  });
  app.get('/browser-backup', (c) => (fs.existsSync(FILE) ? c.body(fs.readFileSync(FILE, 'utf8'), 200, { 'content-type': 'application/json' }) : c.json({ none: true })));
  app.delete('/browser-backup', (c) => (fs.rmSync(FILE, { force: true }), c.json({ ok: true })));
}
