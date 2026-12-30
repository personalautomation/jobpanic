// The extension's settings kept by the companion (~/.config/jobpanic/settings.json, 600) for the work it does by itself:
// the Hirify queue prepared ahead (hirify-prepare.ts) needs the analysis's settings and the Hirify key (the user's
// decision, 2026-12-09). Sent by the extension on every sync and when the settings are saved.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { type Lang, isLang, tr } from '../../shared/i18n.ts';
import type { Settings } from './routes/common.ts';

export type SavedSettings = Settings & { uiLanguage: Lang; hirifyKey: string };

export const FILE = path.join(os.homedir(), '.config', 'jobpanic', 'settings.json');
const str = (v: unknown) => (typeof v === 'string' ? v : '');

/** Only what the work here needs. */
export function saveSettings(given: unknown): SavedSettings | null {
  const s = (given ?? {}) as Record<string, unknown>;
  if (s.provider !== 'api' && s.provider !== 'subscription') return null;
  const kept: SavedSettings = {
    provider: s.provider, apiKey: str(s.apiKey), model: str(s.model), effort: (str(s.effort) || 'medium') as SavedSettings['effort'],
    sessionsDir: str(s.sessionsDir), rootDir: str(s.rootDir), masterCvDir: str(s.masterCvDir),
    ...(typeof s.positionMinKeywords === 'number' && { positionMinKeywords: s.positionMinKeywords }),
    uiLanguage: isLang(s.uiLanguage) ? s.uiLanguage : 'ru', hirifyKey: str(s.hirifyKey).trim(),
  };
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(kept, null, 2), { mode: 0o600 });
  fs.chmodSync(FILE, 0o600);
  return kept;
}

export function savedSettings(): SavedSettings | null {
  try {
    return JSON.parse(fs.readFileSync(FILE, 'utf8')) as SavedSettings;
  } catch {
    return null;
  }
}

export function settingsOrThrow(): SavedSettings {
  const s = savedSettings();
  if (!s) throw new Error(tr('Компаньон не знает настройки: сохраните их ещё раз.', 'The companion does not know the settings: save them again.'));
  return s;
}
