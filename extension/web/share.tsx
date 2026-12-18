// "Share" on the phone (the app's share_target, docs/mobile.md): a link and text from LinkedIn, Chrome, Telegram… go to the
// panel, which analyses them. A vacancy is known by its address (repeats, the main link), so a text needs its link: one
// shared without it, or the page opened by itself (🔎 on the dashboard), asks for it.
import { useState } from 'react';
import { tr } from '../../shared/i18n.ts';
import { mount } from '../lib/mount.tsx';

const firstLink = (s: string) => /https?:\/\/[^\s<>"]+/.exec(s)?.[0]?.replace(/[).,;]+$/, '') ?? '';

function panelFor(url: string, text: string): string {
  const p = new URLSearchParams({ tabId: '1', url });
  if (text) p.set('text', text);
  return `/app/sidepanel.html?${p}`;
}

const p = new URLSearchParams(location.search);
const sharedText = [p.get('title'), p.get('text')].filter(Boolean).join('\n');
const sharedLink = p.get('url') || firstLink(sharedText);
if (sharedLink) location.replace(panelFor(sharedLink, sharedText));
else mount(<Share text={sharedText} />);

function Share({ text: given }: { text: string }) {
  const [link, setLink] = useState('');
  const [text, setText] = useState(given);
  const url = firstLink(link) || firstLink(text);
  return (
    <main className="app share-page">
      <h2>{tr('Разобрать вакансию', 'Analyse a vacancy')}</h2>
      <p className="muted small">
        {tr(
          'Проще всего: в LinkedIn или Chrome нажмите «Поделиться» и выберите JobPanic. Здесь — ссылка на вакансию и, если страница не открывается без входа, её текст.',
          'Easiest: press “Share” in LinkedIn or Chrome and choose JobPanic. Here: the vacancy’s link and, when its page does not open without a login, its text.',
        )}
      </p>
      <label>
        {tr('Ссылка на вакансию', 'The vacancy’s link')}
        <input type="url" style={{ width: '100%' }} value={link} onChange={(e) => setLink(e.target.value)} />
      </label>
      <label>
        {tr('Текст вакансии (необязательно)', 'The vacancy’s text (optional)')}
        <textarea rows={8} style={{ width: '100%' }} value={text} onChange={(e) => setText(e.target.value)} />
      </label>
      <p>
        <button className="primary" disabled={!url} onClick={() => location.assign(panelFor(url, text))}>{tr('Разобрать', 'Analyse')}</button>{' '}
        <a href="/app/dashboard.html">{tr('Все вакансии', 'All vacancies')}</a>
      </p>
    </main>
  );
}
