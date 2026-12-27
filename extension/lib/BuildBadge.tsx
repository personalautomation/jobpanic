import { useEffect, useState } from 'react';
import { tr } from '../../shared/i18n.ts';
import { buildTime, messageOf } from '../../shared/problems.ts';
import { backgroundIsOld } from './engine-client.ts';
import { logProblem } from './problems.ts';
import { isBusy } from './unfinished.ts';
import { type Latest, applyStaged, latestBuild, reloadExtension } from './update.ts';
import { BACKGROUND, BUILD_ID, CODE } from './version.ts';

const PAGE = location.pathname.replace(/^\//, '');

/**
 * This page's code against the newest build (lib/update.ts). "⟳ Update"
 * only when it matters here: the background or the manifest changed (the whole extension is reloaded), or this page's own
 * code did (only the page is). It waits for the background's work to end; a second click does not. A build that changed only other pages offers nothing. `onlyStale`: nothing else is shown
 * (lib/mount.tsx puts it in a corner of every page without a badge of its own). `always`: the button whatever the build, to
 * reload the extension (an error banner: only that helps).
 */
export function BuildBadge({ onlyStale = false, always = false }: { onlyStale?: boolean; always?: boolean }) {
  const [latest, setLatest] = useState<Latest | null | undefined>(undefined);
  const [waiting, setWaiting] = useState(false);
  const [failed, setFailed] = useState('');
  const [old, setOld] = useState(false);
  useEffect(() => {
    backgroundIsOld().then(setOld);
    const check = () => latestBuild().then(setLatest, () => setLatest(null));
    check();
    const t = setInterval(check, 60_000);
    return () => clearInterval(t);
  }, []);
  const mine = buildTime(BUILD_ID);
  const build = latest?.build;
  const when = build ? buildTime(build.buildId) : '';
  const changed = !!build?.background && build.background !== BACKGROUND;
  const extension = always || old || changed;
  const page = !!build?.pages?.[PAGE] && build.pages[PAGE] !== CODE;
  const update = async () => {
    setWaiting(false);
    setFailed('');
    try {
      if (latest?.staged) await applyStaged();
      if (extension) await reloadExtension();
      else location.reload();
    } catch (e) {
      setFailed(messageOf(e));
      void logProblem('extension not updated', e);
    }
  };
  const click = async () => (extension && !waiting && (await isBusy()) ? setWaiting(true) : update());
  useEffect(() => {
    if (!waiting) return;
    const t = setInterval(() => void isBusy().then((busy) => busy || void update()), 1000);
    return () => clearInterval(t);
  }, [waiting]);
  if (extension || page)
    return (
      <button
        className="stale"
        title={
          waiting
            ? tr('Фоновый процесс ещё работает (анализ, чат или формы): обновлю, когда закончит. Нажмите ещё раз, чтобы не ждать.', 'The background is still at work (an analysis, a chat or forms): it is updated when that ends. Click again not to wait.')
            : failed ||
              (old
                ? tr('Фоновый процесс расширения ещё старый. Нажмите, чтобы перезагрузить расширение.', 'The extension background is still old. Click to reload the extension.')
                : changed
                  ? tr(`В сборке ${when} изменился фоновый процесс. Нажмите, чтобы перезагрузить расширение.`, `Build ${when} changed the background. Click to reload the extension.`)
                  : extension
                    ? tr('Нажмите, чтобы перезагрузить расширение.', 'Click to reload the extension.')
                    : tr(`В сборке ${when} изменился код этой страницы. Нажмите, чтобы перезагрузить её.`, `Build ${when} changed this page's code. Click to reload it.`))
        }
        onClick={() => void click()}
      >
        {mine} · ⟳ {waiting ? tr('Обновлю после работы', 'Updating after the work') : failed ? tr('Не обновилось', 'Not updated') : tr('Обновить', 'Update')}
      </button>
    );
  if (onlyStale) return null;
  return (
    <span
      className="build muted small"
      title={latest === null ? tr('Не удалось прочитать build.json', 'Could not read build.json') : tr('Код этой страницы и фонового процесса не менялся', 'The code of this page and of the background has not changed')}
    >
      {mine}
      {build?.pages?.[PAGE] === CODE && build.background === BACKGROUND && <span className="fresh"> ✓ {tr('актуальна', 'up to date')}</span>}
    </span>
  );
}
