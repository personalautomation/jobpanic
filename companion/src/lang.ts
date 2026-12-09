// The language of a request (the extension's `x-jobpanic-lang`), or of the work the companion does by itself.
import { AsyncLocalStorage } from 'node:async_hooks';
import { type Lang, setLangSource } from '../../shared/i18n.ts';

const current = new AsyncLocalStorage<Lang>();
setLangSource(() => current.getStore() ?? 'ru');

export const inLang = <T,>(lang: Lang, f: () => T): T => current.run(lang, f);
