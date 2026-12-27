import { reloadExtension } from './update.ts';
import { useState } from 'react';
import { tr } from '../../shared/i18n.ts';
import { problemLine } from '../../shared/problems.ts';
import { health } from './companion.ts';
import { backgroundBuild } from './engine-client.ts';
import { listProblems } from './problems.ts';
import { loadSettings } from './settings.ts';
import { BUILD_ID, CODE } from './version.ts';

/** Everything Claude needs to find the bug, without anything private (see shared/problems.ts). */
async function report(): Promise<string> {
  const s = await loadSettings();
  const [background, companion, problems] = await Promise.all([backgroundBuild(), health(s), listProblems()]);
  const v = companion?.version;
  return [
    `JobPanic: page ${BUILD_ID} (${CODE}), background ${background}`,
    `companion: ${companion ? (v ? `${v.commit}${v.dirty ? ' + uncommitted changes' : ''}, started ${v.startedAt}` : 'running, version unknown') : 'off'}`,
    `settings: ${s.provider}, key ${s.apiKey ? 'set' : 'not set'}, ${s.model}, effort ${s.effort}, ${s.uiLanguage}, source search ${s.findSource ? (s.sourceWebSearch ? 'with web' : 'without web') : 'off'}`,
    navigator.userAgent,
    '',
    ...problems.slice(-10).reverse().map((p) =>
      [`${p.lastAt}${p.count > 1 ? ` (${p.count} times since ${p.at})` : ''}${p.expected ? ' expected' : ''}`, problemLine(p), p.stack, p.trail?.length && `before it:\n${p.trail.join('\n')}`].filter(Boolean).join('\n'),
    ),
  ].join('\n');
}

/** Every error banner, so none lacks "Copy for Claude" (a short error text beside a button has none: the user's decision). reload: only reloading the extension helps; small: inside a form or a list. */
export function ErrorBanner({ message, reload, small }: { message: string; reload?: boolean; small?: boolean }) {
  return (
    <div className={small ? 'banner error small' : 'banner error'}>
      {message}
      <div className="sub row">
        {reload && <button className="primary" onClick={() => void reloadExtension()}>⟳ {tr('Обновить', 'Update')}</button>}
        <CopyForClaude />
      </div>
    </div>
  );
}

export function CopyForClaude() {
  const [label, setLabel] = useState('');
  return (
    <button
      type="button"
      title={tr('Версии, настройки без ключа и последние записи журнала ошибок', 'Versions, settings without the key and the latest entries of the error log')}
      onClick={() =>
        report()
          .then((text) => navigator.clipboard.writeText(text))
          .then(() => setLabel(`✓ ${tr('Скопировано', 'Copied')}`), () => setLabel(tr('Не удалось скопировать', 'Could not copy')))
      }
    >
      {label || `🐞 ${tr('Скопировать для Claude', 'Copy for Claude')}`}
    </button>
  );
}
