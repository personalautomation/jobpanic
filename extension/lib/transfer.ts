// Moving the extension to another folder (or installing it again): Chrome sees another extension, with empty storage.
// The old one leaves everything it keeps with the companion (`saveForMove`), the new one takes it back at its install
// (`restoreAfterMove`, the background) and the companion's copy is deleted (docs/config.md).
import { DEFAULT_SETTINGS, type Settings, loadSettings } from './settings.ts';
import { dumpStores, restoreStores } from './store.ts';

interface Backup {
  local: Record<string, unknown>;
  db: Record<string, [IDBValidKey, unknown][]>;
}

const url = (s: Pick<Settings, 'companionUrl'>) => s.companionUrl.replace(/\/$/, '') + '/browser-backup';

/** Returns how many records went. */
export async function saveForMove(): Promise<number> {
  const backup: Backup = { local: await browser.storage.local.get(null), db: await dumpStores() };
  const r = await fetch(url(await loadSettings()), { method: 'POST', body: JSON.stringify(backup), headers: { 'content-type': 'application/json' } });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return Object.values(backup.db).reduce((n, rows) => n + rows.length, Object.keys(backup.local).length);
}

/** At the install: true when a backup was there and is back. The companion's address is the default one then. */
export async function restoreAfterMove(): Promise<boolean> {
  const r = await fetch(url(DEFAULT_SETTINGS));
  const backup = (await r.json()) as Backup | { none: true };
  if (!r.ok || 'none' in backup) return false;
  await browser.storage.local.set(backup.local);
  await restoreStores(backup.db);
  await fetch(url(DEFAULT_SETTINGS), { method: 'DELETE' });
  return true;
}
