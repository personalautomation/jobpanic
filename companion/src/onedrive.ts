// Word on the phone edits the resume's copy itself, and OneDrive brings the change back, when the copy is in the user's
// personal OneDrive (the root folder synced by it: docs/mobile.md). Word opens a file of OneDrive by its address there,
// https://d.docs.live.net/<the account's cid>/<path in OneDrive>; both come from Windows' registry, read once.
import { execFileSync } from 'node:child_process';
import { toWindowsPath } from './config.ts';

const REG = '/mnt/c/Windows/System32/reg.exe';
let account: { folder: string; cid: string } | null | undefined;

function personal() {
  if (account !== undefined) return account;
  account = null;
  if (process.env.VITEST) return account;
  try {
    const out = execFileSync(REG, ['query', 'HKCU\\Software\\Microsoft\\OneDrive\\Accounts\\Personal'], { encoding: 'utf8', timeout: 10_000, stdio: ['ignore', 'pipe', 'ignore'] });
    const folder = /UserFolder\s+REG_SZ\s+(.+)/.exec(out)?.[1].trim();
    const cid = /\scid\s+REG_SZ\s+(\S+)/.exec(out)?.[1];
    if (folder && cid) account = { folder: folder.replace(/\\$/, ''), cid };
  } catch {
    // no OneDrive (or not Windows): no link
  }
  return account;
}

/** The ms-word: link that opens this file for editing in Word, when it is in the personal OneDrive; else undefined. */
export function wordLink(file: string): string | undefined {
  const a = personal();
  const win = toWindowsPath(file);
  if (!a || !win.toLowerCase().startsWith(a.folder.toLowerCase() + '\\')) return undefined;
  const inside = win.slice(a.folder.length + 1).split('\\').map(encodeURIComponent).join('/');
  return `ms-word:ofe|u|https://d.docs.live.net/${a.cid}/${inside}`;
}
