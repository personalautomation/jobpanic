import { type ReactNode, StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BuildBadge } from './BuildBadge.tsx';
import { initLang } from './lang.ts';
import { loadUserConfig } from './user-config.ts';
import { watchErrors } from './problems.ts';
import { PageGuard } from './PageGuard.tsx';
import { watchPage } from './perf.ts';
import './style.css';

/**
 * Shows an extension page, in the language of the settings from the first render. `badge`: "⟳ Update" in a corner when
 * this page's code is old (lib/BuildBadge.tsx); false for a page that shows a badge of its own.
 */
export function mount(page: ReactNode, badge = true): void {
  watchErrors();
  const corner = badge && <div className="corner-badge"><BuildBadge onlyStale /></div>;
  // The configuration too: the questions' names and order are read while rendering.
  Promise.all([initLang(), loadUserConfig()]).then(() => {
    createRoot(document.getElementById('root')!).render(<StrictMode><PageGuard>{page}</PageGuard>{corner}</StrictMode>);
    watchPage();
  });
}
