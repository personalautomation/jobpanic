import type { Lang } from '../../shared/i18n.ts';

export interface Settings {
  /** Interface language: the panel, the settings, companion messages, the report and the model's justifications. */
  uiLanguage: Lang;
  provider: 'api' | 'subscription';
  apiKey: string;
  /** Key of the Hirify Agent API (lib/hirify.ts). Stays in the extension: `request` never sends it to the companion. */
  hirifyKey: string;
  /** Model for the vacancy analysis. */
  model: string;
  effort: 'low' | 'medium' | 'high' | 'xhigh' | 'max';
  companionUrl: string;
  continueTarget: 'desktop' | 'terminal';
  /** Folder for session logs; Windows, \\wsl.localhost or Linux path. Empty = companion default. */
  sessionsDir: string;
  /** Root folder: session logs go to <root>\sessions, application files (v2) here too. */
  rootDir: string;
  /** Folder with master resumes. */
  masterCvDir: string;
  /** Add the Position section to the resume when it lacks more than this many of the vacancy's specific keywords (step E). */
  positionMinKeywords: number;
  /** Look for the original posting (company site / ATS) after each analysis. */
  findSource: boolean;
  /** Allow the web search step (costs tokens; paid searches on the API). */
  sourceWebSearch: boolean;
  /** Model for the web search step: a cheap one is enough to find a company site. */
  sourceModel: string;
}

export const DEFAULT_SETTINGS: Settings = {
  uiLanguage: 'ru',
  provider: 'subscription',
  apiKey: '',
  hirifyKey: '',
  model: 'claude-sonnet-5-6',
  effort: 'medium',
  companionUrl: 'http://localhost:7878',
  continueTarget: 'desktop',
  sessionsDir: '',
  // Empty = the companion's default: <Windows profile>\Downloads\JobPanic and its masterCV folder.
  rootDir: '',
  masterCvDir: '',
  positionMinKeywords: 15,
  findSource: true,
  sourceWebSearch: true,
  sourceModel: 'claude-haiku-5-5',
};

export async function loadSettings(): Promise<Settings> {
  const s = await browser.storage.local.get('settings');
  return { ...DEFAULT_SETTINGS, ...(s.settings as Partial<Settings> | undefined) };
}

export async function saveSettings(s: Settings): Promise<void> {
  await browser.storage.local.set({ settings: s });
}
