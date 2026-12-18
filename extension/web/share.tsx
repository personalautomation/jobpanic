// "Share" on the phone (the app's share_target, docs/mobile.md): a link and text from LinkedIn, Chrome, Telegram… go to the
// panel, which analyses them. Opened without them (⊕ on the dashboard): a field for a link or a vacancy's text.
import { useState } from 'react';
import { tr } from '../../shared/i18n.ts';
import { mount } from '../lib/mount.tsx';
import { selectionOf } from './vacancy-tab.ts';

const firstLink = (s: string) => /https?:\/\/[^\s<>"]+/.exec(s)?.[0]?.replace(/[).,;]+$/, '') ?? '';

function panelFor(url: string, text: string): string {
  const p = new URLSearchParams({ tabId: '1', url });
  if (text) p.set('text', text);
  return `/app/sidepanel.html?${p}`;
}

/** The panel for what was shared, or '' when there is nothing to analyse. */
function target(url: string, text: string): string {
  const link = url || firstLink(text);
  return link || selectionOf(text) ? panelFor(link, text) : '';
}

const p = new URLSearchParams(location.search);
const shared = target(p.get('url') ?? '', [p.get('title'), p.get('text')].filter(Boolean).join('\n'));
if (shared) location.replace(shared);
else mount(<Share />);

function Share() {
  const [value, setValue] = useState('');
  const go = target('', value);
  return (
    <main className="app share-page">
      <h2>{tr('Разобрать вакансию', 'Analyse a vacancy')}</h2>
      <p className="muted small">
        {tr(
          'Вставьте ссылку на вакансию или её текст. Проще: в LinkedIn или Chrome нажмите «Поделиться» и выберите JobPanic.',
          'Paste the vacancy’s link or its text. Easier: press “Share” in LinkedIn or Chrome and choose JobPanic.',
        )}
      </p>
      <textarea rows={8} style={{ width: '100%' }} value={value} onChange={(e) => setValue(e.target.value)} />
      <p>
        <button disabled={!go} onClick={() => location.assign(go)}>{tr('Разобрать', 'Analyse')}</button>{' '}
        <a href="/app/dashboard.html">{tr('Все вакансии', 'All vacancies')}</a>
      </p>
    </main>
  );
}
