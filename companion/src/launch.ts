import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { CLAUDE_BIN, DISTRO, RULES_DIR, WT_EXE, toWindowsPath } from './config.ts';
import { chatsDir } from './sessions.ts';
import { FILE as SETTINGS_FILE, savedSettings } from './saved-settings.ts';
import { launchDetached, runPowerShell } from './word.ts';
import { tr } from '../../shared/i18n.ts';

export type ContinueTarget = 'desktop' | 'terminal';

const FIRST_PROMPT = 'Начни по инструкции в CLAUDE.md и жди моих вопросов.';

/**
 * Claude in folder `dir` with `instructions` as its CLAUDE.md (a session's, the review of the disagreements with the model's),
 * rewritten first, so a folder from an older template gets the current instructions. `api`: Claude Code in the terminal with the
 * user's API key (the user's decision, 2026-12-30: with the provider `api` nothing goes by the subscription; Claude for Windows takes no key).
 */
export async function openClaude(dir: string, target: ContinueTarget | 'api', instructions: string): Promise<string> {
  if (target === 'api' && !savedSettings()?.apiKey) throw new Error(tr('Компаньон не знает ключ API: сохраните настройки ещё раз.', 'The companion does not know the API key: save the settings again.'));
  fs.writeFileSync(path.join(dir, 'CLAUDE.md'), instructions);
  return target === 'desktop' ? openDesktop(dir) : openTerminal(dir, target === 'api');
}

/**
 * Claude for Windows, Code tab, new local session in the session folder (a C:\\ folder: the link
 * ignores \\wsl.localhost folders and opens Documents). Documented link: claude://code/new?folder=<abs path>.
 * No q= prompt: with one, Desktop asks "Trust this workspace?" on every click, even for a trusted folder
 * (only a link without a prompt may skip it). The folder's CLAUDE.md says what to read first, including
 * where earlier chats are: a link cannot reopen an existing Desktop chat, so a repeat click starts a new one.
 */
async function openDesktop(dir: string): Promise<string> {
  const url = `claude://code/new?folder=${encodeURIComponent(toWindowsPath(dir))}`;
  // Process.Start (ShellExecute) resolves the Store app's claude:// registration and takes the URL literally
  // (Start-Process globs it as a path); explorer.exe picks a leftover HKCU\Software\Classes\claude key with
  // no open command and opens Documents. Awaited, so a PowerShell failure reaches the panel; a protocol with
  // no handler gets Windows' "choose an app" dialog and exits 0.
  await runPowerShell(['-Command', `[void][Diagnostics.Process]::Start('${url.replace(/'/g, "''")}')`], 'Claude', 20_000);
  return 'desktop';
}

/** Claude Code (WSL) in a new Windows Terminal window. A repeat click resumes the same chat. */
function openTerminal(dir: string, byKey: boolean): string {
  // The key is read from the companion's settings when claude asks for it: never written into this folder, which may be in OneDrive.
  // An apiKeyHelper goes before the subscription's login, and claude does not ask about it as it does about ANTHROPIC_API_KEY.
  const helper = `"${process.execPath}" -p 'JSON.parse(require("fs").readFileSync("${SETTINGS_FILE}","utf8")).apiKey'`;
  const settings = byKey ? ` --settings '${JSON.stringify({ apiKeyHelper: helper }).replace(/'/g, `'\\''`)}'` : '';
  const script = path.join(dir, 'continue.sh');
  fs.writeFileSync(
    script,
    `#!/usr/bin/env bash
cd "$(dirname "$0")"
# nvm's node is set up only in interactive shells; hooks run by claude need it: the companion's own node.
export PATH="${path.dirname(process.execPath)}:$PATH"
if compgen -G "${chatsDir(os.homedir(), dir)}/*.jsonl" >/dev/null; then
  exec "${CLAUDE_BIN}" --continue${settings} --add-dir "${RULES_DIR}"
else
  exec "${CLAUDE_BIN}"${settings} --add-dir "${RULES_DIR}" -- "${FIRST_PROMPT}"
fi
`,
    { mode: 0o755 },
  );
  if (!fs.existsSync(WT_EXE)) throw new Error(tr(`Не найден Windows Terminal: ${WT_EXE}`, `Windows Terminal not found: ${WT_EXE}`));
  launchDetached(WT_EXE, ['-w', 'new', 'wsl.exe', '-d', DISTRO, '--cd', dir, '-e', 'bash', '-l', script]);
  return 'terminal';
}
