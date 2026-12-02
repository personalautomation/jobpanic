// Interface language: Russian (default) and English. Every user-facing string exists in both, written
// side by side as tr('русский', 'English') so neither version can be forgotten. No dependencies.

export type Lang = 'ru' | 'en';

/** HTTP header the extension sends with every companion request; the companion answers in that language. */
export const LANG_HEADER = 'x-jobpanic-lang';

export const isLang = (v: unknown): v is Lang => v === 'ru' || v === 'en';

// The extension sets the language from its settings; the companion plugs in the current request's one.
let current: Lang = 'ru';
let source: () => Lang = () => current;

export function setLang(l: Lang): void {
  current = l;
}

/** For the companion: language of the request being handled (AsyncLocalStorage). */
export function setLangSource(get: () => Lang): void {
  source = get;
}

export const getLang = (): Lang => source();

const en = (): boolean => source() === 'en';

export const tr = (ruText: string, enText: string): string => (en() ? enText : ruText);

/** Locale for dates and numbers in the current language. */
export const locale = (): string => (en() ? 'en-GB' : 'ru-RU');

/** «quote» in Russian, “quote” in English. */
export const q = (s: string): string => (en() ? `“${s}”` : `«${s}»`);
