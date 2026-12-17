// The browser's copy of the user's configuration (docs/config.md): read by every page and the background before they use
// it (shared/config.ts config()), sent to the companion and taken from it with each sync. The companion keeps the newer
// one on the disk (<root>\config\jobpanic.json); without it an edit waits here.
import { type UserConfig, isConfig, setConfig } from '../../shared/config.ts';
import { DEFAULT_CONFIG } from '../../shared/default-config.ts';
import { localRuleName } from '../../shared/prompt.ts';
import { tr } from '../../shared/i18n.ts';
import type { UrlRule } from '../../shared/urls.ts';

const KEY = 'userConfig';

// Until the companion has been reached once: the questions as built in, the profile and the fit rules as they were at the
// build (rules/X.local.md, the user's own, wins over rules/X.md, the published example).
const ruleTexts = import.meta.glob<string>('../../rules/*.md', { query: '?raw', import: 'default', eager: true });
/** A rule file as built in (the engine's rules too, until the first sync). */
export const builtInRule = (f: string): string => ruleTexts[`../../rules/${localRuleName(f)}`] ?? ruleTexts[`../../rules/${f}`] ?? '';
export const BUILT_IN_CONFIG: UserConfig = { ...DEFAULT_CONFIG, profile: builtInRule('profile.md'), fit: builtInRule('fit.md') };

/** The browser's copy; none before the first sync. */
export const storedConfig = async (): Promise<UserConfig | undefined> => {
  const v = (await browser.storage.local.get(KEY))[KEY];
  return isConfig(v) ? v : undefined;
};

let watching = false;
/** Makes the browser's copy the one in effect, and keeps it so when it changes. */
export async function loadUserConfig(): Promise<UserConfig> {
  if (!watching) {
    watching = true;
    browser.storage.onChanged?.addListener((changes, area) => {
      const v = area === 'local' ? changes[KEY]?.newValue : undefined;
      if (isConfig(v)) setConfig(v);
    });
  }
  const c = (await storedConfig()) ?? BUILT_IN_CONFIG;
  setConfig(c);
  return c;
}

/** An edit: kept here at once, on the disk with the next sync. */
export async function saveUserConfig(c: UserConfig): Promise<void> {
  const edited = { ...c, changedAt: new Date().toISOString() };
  await browser.storage.local.set({ [KEY]: edited });
  setConfig(edited);
}

/** The companion's answer to the browser's copy (sent with the sync): the one in effect, the newer of the two. */
export async function keepConfig(theirs: unknown): Promise<void> {
  if (!isConfig(theirs) || JSON.stringify(theirs) === JSON.stringify(await storedConfig())) return; // the same: no write, no event in every page (a hand edit may keep its date)
  await browser.storage.local.set({ [KEY]: theirs });
  setConfig(theirs);
}

/** The user's rules changed: only on the browser's own copy (before the first sync the one in effect is the built-in
 * configuration, which would replace the user's on the disk). */
export async function editRules(edit: (rules: UrlRule[]) => UrlRule[]): Promise<void> {
  const c = await storedConfig();
  if (!c) throw new Error(tr('Настройки ещё не получены от companion: правило можно добавить после первой связи с ним.', 'The settings have not come from the companion yet: a rule can be added once it has answered.'));
  await saveUserConfig({ ...c, urlRules: edit(c.urlRules ?? []) });
}
