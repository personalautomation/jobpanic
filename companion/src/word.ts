import { spawn } from 'node:child_process';
import { timed } from './perf.ts';
import fs from 'node:fs';
import path from 'node:path';
import { WIN_HOME, toWindowsPath } from './config.ts';
import { tr } from '../../shared/i18n.ts';
import { messageOf } from '../../shared/problems.ts';

// Word is driven through COM from Windows PowerShell. Scripts live in the Windows temp folder:
// PowerShell does not run scripts from \\wsl.localhost paths without prompts.
const SCRIPT_DIR = path.join(WIN_HOME, 'AppData', 'Local', 'Temp', 'jobpanic');

const COMMON = String.raw`
param([string]$Path, [switch]$ClosedOnly, [switch]$Unedited)
$ErrorActionPreference = 'Stop'
function Get-Word { try { [Runtime.InteropServices.Marshal]::GetActiveObject('Word.Application') } catch { $null } }
# A file in a OneDrive folder is named in Word by its address (https://d.docs.live.net/.../folder/file): its folder and name.
function Same-Doc($x, $p) {
  if ($x.FullName -ieq $p) { return $true }
  if ($x.FullName -notmatch '^https?://') { return $false }
  $tail = '\' + (Split-Path -Leaf (Split-Path $p)) + '\' + (Split-Path -Leaf $p)
  return ([uri]::UnescapeDataString($x.FullName) -replace '/', '\').EndsWith($tail, [StringComparison]::OrdinalIgnoreCase)
}
# A Word started unseen (by these scripts) with no document left is closed.
function Quit-Unseen($w) { if (-not $w.Visible -and $w.Documents.Count -eq 0) { $w.Quit() } }
function Find-Doc($w, $p) { if ($w) { foreach ($x in $w.Documents) { if (Same-Doc $x $p) { return $x } } } return $null }
`;

const SCRIPTS: Record<string, string> = {
  // Opens the copy for review: all markup, vertical Revisions pane, Review tab and English keyboard (best effort).
  'open-review.ps1': COMMON + String.raw`
$w = Get-Word
if (-not $w) { $w = New-Object -ComObject Word.Application }
$w.Visible = $true
$d = Find-Doc $w $Path
$fresh = -not $d
if ($fresh) { $d = $w.Documents.Open($Path) }
$d.Activate()
$win = $d.ActiveWindow
$win.View.Type = 3
$win.View.ShowRevisionsAndComments = $true
$win.View.RevisionsView = 0
$win.View.RevisionsFilter.Markup = 2
$win.View.RevisionsFilter.View = 0
# Changes of formatting alone (the phrases in bold) are not marked: the bold is seen in the text. Accept all takes them too.
try { $win.View.ShowFormatChanges = $false } catch {}
if ($fresh) { try { $w.CommandBars.ExecuteMso('ReviewReviewingPaneVertical') } catch {} }
$win.WindowState = 1
$win.Activate()
# Word in front of Chrome, then this document in front of Word's other windows (their names are the same).
try {
  Add-Type -AssemblyName Microsoft.VisualBasic
  $proc = Get-Process WINWORD | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1
  if ($proc) { [Microsoft.VisualBasic.Interaction]::AppActivate($proc.Id); Start-Sleep -Milliseconds 300; $win.Activate() }
} catch {}
# The keyboard is switched to English (US): the resume is in English.
try { [void]$w.Keyboard(1033) } catch {}
# The Review tab by its id, not by Alt+R: keys depend on the keyboard layout (nothing happens in Russian)
# and go to whichever window is in front. A window just opened shows its ribbon a little later.
try {
  Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
  $root = [Windows.Automation.AutomationElement]::FromHandle([IntPtr]$win.Hwnd)
  $byId = New-Object Windows.Automation.PropertyCondition([Windows.Automation.AutomationElement]::AutomationIdProperty, 'TabReviewWord')
  for ($i = 0; $i -lt 10; $i++) {
    try {
      $tab = $root.FindFirst([Windows.Automation.TreeScope]::Descendants, $byId)
      if ($tab) {
        $sel = $tab.GetCurrentPattern([Windows.Automation.SelectionItemPattern]::Pattern)
        if (-not $sel.Current.IsSelected) { $sel.Select() }
        break
      }
    } catch {}
    Start-Sleep -Milliseconds 300
  }
} catch {}
'opened'
`,
  // Explorer with the file selected. The path is quoted after the switch: explorer splits switches on
  // commas, and folder names keep them ("Stripe (Project Manager, Payments) ...").
  'show-in-folder.ps1': COMMON + String.raw`
Start-Process explorer.exe -ArgumentList "/select,${'`'}"$Path${'`'}""
# The file's path in the clipboard too: paste it into the form's file dialog instead of dragging.
try { Set-Clipboard -Value $Path } catch {}
'opened'
`,
  // The history's 📂: the same for a file, or the folder itself; the clipboard is left alone.
  'open-folder.ps1': COMMON + String.raw`
if (Test-Path -LiteralPath $Path -PathType Leaf) { Start-Process explorer.exe -ArgumentList "/select,${'`'}"$Path${'`'}"" }
else { Start-Process explorer.exe -ArgumentList "${'`'}"$Path${'`'}"" }
'opened'
`,
  // A resume in Word as it is; a text in Notepad: Windows has no program for .md and would ask for one.
  'open-file.ps1': COMMON + String.raw`
if ([IO.Path]::GetExtension($Path) -ieq '.md') { Start-Process notepad.exe -ArgumentList "${'`'}"$Path${'`'}"" }
else { Invoke-Item -LiteralPath $Path }
'opened'
`,
  // Closes every Explorer window showing this folder, whoever opened it (matched by path, not by the
  // window we opened: nothing to keep between the two clicks, no race with windows opened meanwhile).
  'close-folder.ps1': COMMON + String.raw`
$n = 0
foreach ($win in @((New-Object -ComObject Shell.Application).Windows())) {
  try { $p = $win.Document.Folder.Self.Path } catch { continue }
  if ($p -and $p.TrimEnd('\') -ieq $Path.TrimEnd('\')) { $win.Quit(); $n++ }
}
"closed $n"
`,
  // Before an application is sent (a failure stops the sending: what goes out is what was saved) and after
  // "Отклик отправлен" (best effort). Saved first (nothing typed in it is lost), then closed; a hidden Word left
  // with no documents (one we started) quits.
  'close-doc.ps1': COMMON + String.raw`
$w = Get-Word
$d = Find-Doc $w $Path
if (-not $d) { 'closed 0'; exit }
if (-not $d.Saved) { $d.Save() }
$d.Close()
Quit-Unseen $w
'closed 1'
`,
  // Same as Review > Accept > Accept All Changes and Stop Tracking, then save, and a PDF of it next to it
  // (same name, overwritten): some application forms take only PDF. Best effort: a PDF held by a viewer
  // must not fail the accept (the copy is saved by then); the panel and the journal say so.
  'accept-all.ps1': COMMON + String.raw`
$w = Get-Word
$d = Find-Doc $w $Path
# Open in Word here: its copy in memory may be older than the file (src/pdf-follow.ts leaves it for later).
if ($d -and $ClosedOnly) { "open"; return }
# Edited again since the accept: only a click accepts that (src/routes/cv.ts pdfAgain runs this unasked).
if ($d -and $Unedited -and (-not $d.Saved -or $d.Revisions.Count)) { "no pdf: edited since the accept"; return }
$opened = $false
if (-not $d) {
  if (-not $w) { $w = New-Object -ComObject Word.Application; $w.Visible = $false }
  $d = $w.Documents.Open($Path); $opened = $true
}
$n = $d.Revisions.Count
$d.Revisions.AcceptAll()
if ($d.TrackRevisions) { $d.TrackRevisions = $false }
# Saved only when changed: the copy may be edited elsewhere meanwhile (Word on the phone, through OneDrive).
if (-not $d.Saved) { $d.Save() }
# Held for a moment (OneDrive, an upload): tried a few times.
for ($i = 1; $i -le 5; $i++) {
  try { $d.ExportAsFixedFormat([IO.Path]::ChangeExtension($Path, '.pdf'), 17); break }
  catch { if ($i -eq 5) { "no pdf: $($_.Exception.Message -replace '\s+', ' ')" } else { Start-Sleep -Seconds 2 } }
}
# A Word started here, unseen, is closed with the document (src/pdf-follow.ts runs this unasked).
if ($opened) { $d.Close(); Quit-Unseen $w } else { try { $d.ActiveWindow.View.SplitSpecial = 0 } catch {} }
"accepted $n"
`,
};

const POWERSHELL = '/mnt/c/Windows/System32/WindowsPowerShell/v1.0/powershell.exe';

// The script about to run, checked on every call: the temp folder may have been emptied while the companion runs, and a
// missing close-doc.ps1 would let a resume go out without the edits not yet saved in Word.
function ensureScript(name: string): void {
  fs.mkdirSync(SCRIPT_DIR, { recursive: true });
  const file = path.join(SCRIPT_DIR, name);
  const content = SCRIPTS[name]!.replace(/\n/g, '\r\n');
  if (!fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== content) fs.writeFileSync(file, content);
}

function runScript(name: string, file: string, timeoutMs?: number, flags: string[] = []): Promise<string> {
  const who = name.includes('folder') ? tr('Проводник', 'Explorer') : name === 'open-file.ps1' ? 'Windows' : 'Word';
  ensureScript(name);
  return runPowerShell(['-ExecutionPolicy', 'Bypass', '-File', toWindowsPath(path.join(SCRIPT_DIR, name)), '-Path', toWindowsPath(file), ...flags], who, timeoutMs, name);
}

/** Runs Windows PowerShell and waits: resolves with its output, rejects with "<who>: <error>". */
export function runPowerShell(args: string[], who: string, timeoutMs = 90_000, script = who): Promise<string> {
  return timed(`PowerShell ${script}`, () => new Promise<string>((resolve, reject) => {
    const child = spawn(POWERSHELL, ['-NoProfile', '-NonInteractive', ...args], { cwd: '/mnt/c' });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error(tr(`${who} не ответил вовремя.`, `${who} did not respond in time.`)));
    }, timeoutMs);
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(new Error(tr(`Не удалось запустить PowerShell: ${e.message}`, `Could not start PowerShell: ${e.message}`)));
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(out.trim());
      else reject(new Error(`${who}: ${(err || out).replace(/\r/g, '').trim().slice(0, 500)}`));
    });
  }));
}

/**
 * Starts a Windows program and forgets it. A missing binary must not crash the companion: spawn
 * reports ENOENT as an 'error' event, which would be uncaught without a listener.
 */
export function launchDetached(cmd: string, args: string[]): void {
  const child = spawn(cmd, args, { cwd: '/mnt/c', detached: true, stdio: 'ignore' });
  child.on('error', (e) => console.error(`Не удалось запустить ${cmd}: ${e.message}`));
  child.unref();
}

/** Opens the resume in Word ready for review; falls back to a plain open if automation fails. */
export async function openForReview(file: string): Promise<void> {
  try {
    await runScript('open-review.ps1', file);
  } catch {
    launchDetached('/mnt/c/Windows/explorer.exe', [toWindowsPath(file)]);
  }
}

/** Opens the file's folder in Explorer with the file selected and puts its path in the clipboard (for the application form). */
export async function showInFolder(file: string): Promise<boolean> {
  try {
    await runScript('show-in-folder.ps1', file, 30_000);
    return true;
  } catch (e) {
    console.error(`Не удалось открыть папку в Проводнике: ${messageOf(e)}`);
    return false;
  }
}

/** Opens Explorer on a file (selected) or on a folder; unlike showInFolder, never touches the clipboard. */
export async function openInExplorer(target: string): Promise<void> {
  await runScript('open-folder.ps1', target, 30_000);
}

/** Opens a resume in Word (not for review) or a text in Notepad. */
export async function openFile(file: string): Promise<void> {
  await runScript('open-file.ps1', file, 30_000);
}

/** Closes the Explorer windows showing `folder` (after the application went out). Best effort. */
export async function closeFolderWindows(folder: string): Promise<void> {
  try {
    await runScript('close-folder.ps1', folder, 30_000);
  } catch (e) {
    console.error(`Не удалось закрыть окна Проводника: ${messageOf(e)}`);
  }
}

/** Saves and closes the resume in Word if it is open; throws when Word could not (before sending: what goes out is what was saved). */
export async function saveAndCloseDocument(file: string): Promise<void> {
  await runScript('close-doc.ps1', file, 30_000).catch((e) => {
    const why = messageOf(e);
    throw new Error(tr(`Word не смог сохранить резюме, ничего не отправлено. Сохраните его в Word и попробуйте снова. ${why}`, `Word could not save the resume, so nothing was sent. Save it in Word and try again. ${why}`));
  });
}

/** Saves and closes the resume in Word if it is open (after the application went out). Best effort. */
export async function closeDocument(file: string): Promise<void> {
  try {
    await runScript('close-doc.ps1', file, 30_000);
  } catch (e) {
    console.error(`Не удалось закрыть документ в Word: ${messageOf(e)}`);
  }
}

/**
 * Accepts all tracked changes, stops tracking, saves and exports a PDF next to it; works whether or not the file is open in Word.
 * `pdf` false: the PDF was not written (an older one may be left under its name). `only`, for a run nobody
 * clicked: 'ClosedOnly', nothing is done to a copy open in Word (`open`); 'Unedited', nor to one open with edits since the accept.
 */
export async function acceptAll(file: string, only?: 'ClosedOnly' | 'Unedited'): Promise<{ accepted: number; pdf: boolean; open?: boolean }> {
  const out = await runScript('accept-all.ps1', file, undefined, only ? [`-${only}`] : []);
  if (/^open\s*$/m.test(out)) return { accepted: 0, pdf: false, open: true };
  const noPdf = out.match(/no pdf: ?(.*)/);
  if (noPdf) console.error(`PDF не сохранён (${path.basename(file)}): ${noPdf[1]}`);
  return { accepted: Number(out.match(/accepted (\d+)/)?.[1] ?? 0), pdf: !noPdf };
}
