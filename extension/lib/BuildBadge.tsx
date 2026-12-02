import { useEffect, useState } from 'react';
import { tr } from '../../shared/i18n.ts';
import { buildTime } from '../../shared/problems.ts';
import { health } from './companion.ts';
import { backgroundIsOld } from './engine-client.ts';
import { loadSettings } from './settings.ts';
import { BUILD_ID } from './version.ts';

/** Own build vs the newest build in the folder Chrome loads; offers a one-click reload when stale. */
export function BuildBadge() {
  const [latest, setLatest] = useState<string | null | undefined>(undefined);
  const [old, setOld] = useState(false);
  useEffect(() => {
    backgroundIsOld().then(setOld);
    const check = () => loadSettings().then(health).then((h) => setLatest(h ? h.extensionBuild : null));
    check();
    const t = setInterval(check, 60_000);
    return () => clearInterval(t);
  }, []);
  const mine = buildTime(BUILD_ID);
  const why = old
    ? tr('Фоновый процесс расширения ещё старый. Нажмите, чтобы перезагрузить расширение.', 'The extension background is still old. Click to reload the extension.')
    : latest && latest > BUILD_ID
      ? tr(`Есть сборка ${buildTime(latest)}. Нажмите, чтобы перезагрузить расширение.`, `Build ${buildTime(latest)} is available. Click to reload the extension.`)
      : '';
  if (why)
    return (
      <button className="stale" title={why} onClick={() => browser.runtime.reload()}>
        {mine} · ⟳ {tr('Обновить', 'Update')}
      </button>
    );
  return (
    <span className="build muted small" title={latest === null ? tr('Не удалось проверить: companion недоступен', 'Could not check: the companion is unavailable') : tr('Установлена последняя сборка', 'The latest build is installed')}>
      {mine}
      {latest === BUILD_ID && <span className="fresh"> ✓ {tr('последняя', 'latest')}</span>}
    </span>
  );
}
