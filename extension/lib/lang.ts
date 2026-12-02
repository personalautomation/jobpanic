import { useEffect, useState } from 'react';
import { type Lang, getLang, setLang } from '../../shared/i18n.ts';
import { DEFAULT_SETTINGS, type Settings, loadSettings } from './settings.ts';

function apply(l: Lang): void {
  setLang(l);
  document.documentElement.lang = l;
}

/** Interface language from the settings, set before the first render (no flash of the other language). */
export async function initLang(): Promise<void> {
  apply((await loadSettings()).uiLanguage);
}

/** Re-renders the page (the caller is its root) when the language is changed in the settings. */
export function useLang(): Lang {
  const [lang, setState] = useState<Lang>(getLang());
  useEffect(() => {
    const onChanged = (changes: Record<string, { newValue?: unknown }>, area: string) => {
      if (area !== 'local' || !changes.settings) return;
      const l = (changes.settings.newValue as Partial<Settings> | undefined)?.uiLanguage ?? DEFAULT_SETTINGS.uiLanguage;
      apply(l);
      setState(l);
    };
    browser.storage.onChanged.addListener(onChanged);
    return () => browser.storage.onChanged.removeListener(onChanged);
  }, []);
  return lang;
}
