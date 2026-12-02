import { type ReactNode, StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { initLang } from './lang.ts';
import { watchErrors } from './problems.ts';
import './style.css';

/** Shows an extension page, in the language of the settings from the first render. */
export function mount(page: ReactNode): void {
  watchErrors();
  initLang().then(() => createRoot(document.getElementById('root')!).render(<StrictMode>{page}</StrictMode>));
}
