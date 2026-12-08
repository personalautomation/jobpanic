import { useEffect, useState } from 'react';
import { tr } from '../../shared/i18n.ts';
import { buildTime } from '../../shared/problems.ts';
import { backgroundIsOld } from './engine-client.ts';
import { BACKGROUND, BUILD_ID, CODE } from './version.ts';

/** build.json of the folder Chrome loads (wxt.config.ts stamp): the newest build's hashes. */
interface Build { buildId: string; background: string; pages: Record<string, string> }
const PAGE = location.pathname.replace(/^\//, '');

/**
 * This page's code against the newest build in the folder Chrome loads, read from it directly (no companion). "⟳ Update"
 * only when it matters here: the background or the manifest changed (the whole extension is reloaded), or this page's own
 * code did (only the page is). A build that changed only other pages offers nothing. `onlyStale`: nothing else is shown
 * (lib/mount.tsx puts it in a corner of every page without a badge of its own).
 */
export function BuildBadge({ onlyStale = false }: { onlyStale?: boolean }) {
  const [latest, setLatest] = useState<Build | null | undefined>(undefined);
  const [old, setOld] = useState(false);
  useEffect(() => {
    backgroundIsOld().then(setOld);
    const check = () =>
      fetch(browser.runtime.getURL('/build.json' as '/sidepanel.html'), { cache: 'no-store' })
        .then((r) => r.json() as Promise<Build>)
        .then(setLatest, () => setLatest(null));
    check();
    const t = setInterval(check, 60_000);
    return () => clearInterval(t);
  }, []);
  const mine = buildTime(BUILD_ID);
  const when = latest ? buildTime(latest.buildId) : '';
  const extension = old || (!!latest?.background && latest.background !== BACKGROUND);
  const page = !!latest?.pages?.[PAGE] && latest.pages[PAGE] !== CODE;
  if (extension || page)
    return (
      <button
        className="stale"
        title={
          old
            ? tr('Фоновый процесс расширения ещё старый. Нажмите, чтобы перезагрузить расширение.', 'The extension background is still old. Click to reload the extension.')
            : extension
              ? tr(`В сборке ${when} изменился фоновый процесс. Нажмите, чтобы перезагрузить расширение.`, `Build ${when} changed the background. Click to reload the extension.`)
              : tr(`В сборке ${when} изменился код этой страницы. Нажмите, чтобы перезагрузить её.`, `Build ${when} changed this page's code. Click to reload it.`)
        }
        onClick={() => (extension ? browser.runtime.reload() : location.reload())}
      >
        {mine} · ⟳ {tr('Обновить', 'Update')}
      </button>
    );
  if (onlyStale) return null;
  return (
    <span
      className="build muted small"
      title={latest === null ? tr('Не удалось прочитать build.json', 'Could not read build.json') : tr('Код этой страницы и фонового процесса не менялся', 'The code of this page and of the background has not changed')}
    >
      {mine}
      {latest?.pages?.[PAGE] === CODE && latest.background === BACKGROUND && <span className="fresh"> ✓ {tr('актуальна', 'up to date')}</span>}
    </span>
  );
}
