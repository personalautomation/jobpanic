import { logProblem } from './problems.ts';
import { useEffect, useState } from 'react';
import { type Lang, setLang, tr } from '../../shared/i18n.ts';
import { HIRIFY_MCP, checkHirify } from './hirify.ts';
import { type Settings, loadSettings, saveSettings } from './settings.ts';
import { pushSettings } from './companion.ts';
import { TelegramSettings } from './TelegramSettings.tsx';

const models = (): [id: string, label: string][] => [
  ['claude-haiku-5-5', `Haiku 5.5 — $0.10 / $0.50 ${tr('за 1M токенов', 'per 1M tokens')}`],
  ['claude-sonnet-5-5', 'Sonnet 5.5 — $2 / $10'],
  ['claude-opus-5-5', 'Opus 5.5 — $4 / $20'],
  ['claude-fable-5-2', 'Fable 5.2 — $8 / $40'],
];

/** Model picker; a saved value not in the list (an old id or alias) stays selectable. */
function ModelSelect({ value, onChange, disabled }: { value: string; onChange: (v: string) => void; disabled?: boolean }) {
  const MODELS = models();
  const known = MODELS.some(([id]) => id === value);
  return (
    <select value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
      {!known && <option value={value}>{value}</option>}
      {MODELS.map(([id, label]) => (
        <option key={id} value={id}>{label}</option>
      ))}
    </select>
  );
}

/**
 * The settings form: the options page, and the dashboard's settings page (#settings). On the options page (`standalone`)
 * the page follows the language picked at once; on the dashboard the language changes when saved (useLang there).
 */
export function SettingsForm({ standalone = false }: { standalone?: boolean }) {
  const [s, setS] = useState<Settings | null>(null);
  const [status, setStatus] = useState('');
  useEffect(() => {
    loadSettings().then(setS);
  }, []);
  if (!s) return null;
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setS({ ...s, [k]: v });
  if (standalone) {
    // The page follows the language picked here at once (it is saved with the rest on Save).
    setLang(s.uiLanguage);
    document.documentElement.lang = s.uiLanguage;
    document.title = `JobPanic: ${tr('настройки', 'settings')}`;
  }

  const checkCompanion = async () => {
    const url = s.companionUrl.replace(/\/$/, '') + '/health';
    setStatus(`${tr('Проверяю', 'Checking')} ${url}…`);
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(5000) });
      const d = await r.json().catch(() => ({}));
      if (r.status === 403)
        return setStatus(
          tr(
            `Companion отвечает, но не пускает это расширение (${d.error ?? 'HTTP 403'}). В WSL удалите ~/.config/jobpanic/allowed-origins.json, чтобы привязать заново.`,
            `The companion answers but does not let this extension in (${d.error ?? 'HTTP 403'}). In WSL delete ~/.config/jobpanic/allowed-origins.json to pin it again.`,
          ),
        );
      if (!r.ok || !d.sessionsDir) return setStatus(tr(`Companion по адресу ${url} ответил не так: ${d.error ?? `HTTP ${r.status}`}.`, `The companion at ${url} gave an unexpected answer: ${d.error ?? `HTTP ${r.status}`}.`));
      setStatus(tr(`Companion работает (${url}). Логи по умолчанию: ${d.sessionsDir}`, `The companion works (${url}). Default logs: ${d.sessionsDir}`));
    } catch (e) {
      const why = e instanceof Error ? (e.name === 'TimeoutError' ? tr('нет ответа за 5 с', 'no answer in 5 s') : e.message) : String(e);
      setStatus(tr(`Companion не отвечает (${url}): ${why}. В WSL: systemctl --user status jobpanic-companion`, `The companion does not answer (${url}): ${why}. In WSL: systemctl --user status jobpanic-companion`));
    }
  };

  return (
    <div className="settings">
      {standalone && <h2>JobPanic: {tr('настройки', 'settings')}</h2>}
      <p className="hint">
        {tr(
          'JobPanic ничего не собирает: нет аналитики, счётчиков и своих серверов. Всё хранится на вашем компьютере: в браузере и в папке ниже. Текст вакансии уходит только в Claude (по вашему ключу API или подписке), ключ Hirify только в Hirify и вашему companion на этом компьютере, письма Gmail читает ваш Claude, отклик в Telegram уходит только по вашей кнопке. Поиск первоисточника (ниже) спрашивает открытые списки вакансий сайтов подбора по названию компании и открывает страницы-кандидаты в фоновых вкладках.',
          'JobPanic collects nothing: no analytics, no counters, no servers of its own. Everything is stored on your computer: in the browser and in the folder below. The vacancy text goes only to Claude (with your API key or subscription), the Hirify key only to Hirify and to your companion on this computer, Gmail letters are read by your own Claude, and an application in Telegram goes only on your click. The original posting search (below) asks the public job lists of job sites by the company’s name and opens candidate pages in background tabs.',
        )}
      </p>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          await saveSettings(s);
          setStatus(tr('Сохранено.', 'Saved.'));
          // The companion keeps them for the Hirify queue it prepares ahead; off, it gets them at the next sync.
          void pushSettings(s).catch((e) => logProblem('settings not sent to the companion', e));
        }}
      >
        <label>{tr('Язык интерфейса', 'Interface language')}</label>
        <select value={s.uiLanguage} onChange={(e) => set('uiLanguage', e.target.value as Lang)}>
          <option value="ru">Русский</option>
          <option value="en">English</option>
        </select>
        <div className="hint">
          {tr(
            'Панель, настройки, отчёт и обоснования модели в новых анализах. Повторная вакансия показывается из истории на языке того анализа: ↻ Проанализировать заново.',
            'The panel, settings, report and the model’s justifications in new analyses. A repeat vacancy is shown from history in that analysis’s language: ↻ Analyse again.',
          )}
        </div>

        <label>{tr('Как вызывать Claude', 'How to call Claude')}</label>
        <select value={s.provider} onChange={(e) => set('provider', e.target.value as Settings['provider'])}>
          <option value="subscription">{tr('Подписка (claude -p в WSL)', 'Subscription (claude -p in WSL)')}</option>
          <option value="api">{tr('Anthropic API (ключ)', 'Anthropic API (key)')}</option>
        </select>

        {s.provider === 'api' && (
          <>
            <label>{tr('API-ключ', 'API key')}</label>
            <input type="password" value={s.apiKey} onChange={(e) => set('apiKey', e.target.value)} placeholder="sk-ant-..." />
            <div className="hint">{tr(
              'Хранится локально в Chrome. Расширение отправляет его в Anthropic API напрямую, а для запросов, которые делает companion, и в companion на localhost.',
              'Stored locally in Chrome. The extension sends it to the Anthropic API directly and, for the calls the companion makes, to the companion on localhost.',
            )}</div>
          </>
        )}

        <label>{tr('Модель для анализа вакансии', 'Model for the vacancy analysis')}</label>
        <ModelSelect value={s.model} onChange={(v) => set('model', v)} />
        <div className="hint">{tr('По умолчанию Sonnet 5.5. Opus 5.5 точнее и вдвое дороже.', 'Default Sonnet 5.5. Opus 5.5 is more accurate and twice the price.')}</div>

        <label>{tr('Глубина размышлений (effort)', 'Thinking depth (effort)')}</label>
        <select value={s.effort} onChange={(e) => set('effort', e.target.value as Settings['effort'])}>
          {(['low', 'medium', 'high', 'xhigh', 'max'] as const).map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>

        <label>{tr('API-ключ Hirify', 'Hirify API key')}</label>
        <input type="password" autoComplete="off" value={s.hirifyKey} onChange={(e) => set('hirifyKey', e.target.value.trim())} />
        <div className="hint">
          {tr('Создайте ключ в разделе API на странице ', 'Create a key in the API section of ')}
          <a href="https://hirify.me/account/mcp-api" target="_blank" rel="noreferrer">hirify.me/account/mcp-api</a>
          {tr(
            '. Хранится локально в Chrome и у вашего companion (он заранее читает и анализирует очередь Hirify), отправляется только в Hirify. С ключом на страницах вакансий Hirify в панели есть кнопка «Открыть оригинал»; первоисточник там сам больше не ищется.',
            '. Stored locally in Chrome and by your companion (it reads and analyses the Hirify queue ahead), sent only to Hirify. With a key the panel has the button “Open the original” on Hirify’s vacancy pages; the original posting is no longer searched for there by itself.',
          )}
        </div>

        <label>{tr('Адрес Hirify MCP (для Claude)', 'Hirify MCP address (for Claude)')}</label>
        <div className="row" style={{ flexWrap: 'nowrap' }}>
          <input readOnly value={HIRIFY_MCP} onFocus={(e) => e.target.select()} />
          <button
            type="button"
            onClick={() =>
              navigator.clipboard.writeText(HIRIFY_MCP).then(
                () => setStatus(tr('Адрес Hirify MCP скопирован.', 'The Hirify MCP address is copied.')),
                () => setStatus(tr('Не удалось скопировать адрес.', 'Could not copy the address.')),
              )
            }
          >
            {tr('Копировать', 'Copy')}
          </button>
        </div>
        <div className="hint">
          {tr(
            'Плагину MCP не нужен, ключ здесь не вводится. Чтобы Claude сам работал с Hirify: на странице Hirify выберите In the browser → Claude, затем в Claude откройте Settings → Connectors → Add custom connector, вставьте адрес и войдите в Hirify.',
            'The extension does not need MCP, and there is no key to enter here. To let Claude work with Hirify: on the Hirify page choose In the browser → Claude, then in Claude open Settings → Connectors → Add custom connector, paste the address and sign in to Hirify.',
          )}
        </div>

        <label>{tr('Где продолжать диалог', 'Where to continue the chat')}</label>
        <select value={s.continueTarget} onChange={(e) => set('continueTarget', e.target.value as Settings['continueTarget'])}>
          <option value="desktop">{tr('Claude для Windows (вкладка Code)', 'Claude for Windows (Code tab)')}</option>
          <option value="terminal">{tr('Windows Terminal (Claude Code в WSL)', 'Windows Terminal (Claude Code in WSL)')}</option>
        </select>

        <label>{tr('Адрес companion', 'Companion address')}</label>
        <input value={s.companionUrl} onChange={(e) => set('companionUrl', e.target.value)} />

        <label>{tr('Папка логов сессий', 'Session log folder')}</label>
        <input value={s.sessionsDir} onChange={(e) => set('sessionsDir', e.target.value)} placeholder={tr('по умолчанию: <корневая папка подач>\\sessions', 'default: <applications root folder>\\sessions')} />
        <div className="hint">{tr('Подходят пути C:\\..., \\\\wsl.localhost\\Ubuntu\\... и Linux-пути.', 'Paths like C:\\..., \\\\wsl.localhost\\Ubuntu\\... and Linux paths work.')}</div>

        <label>{tr('Корневая папка подач', 'Applications root folder')}</label>
        <input value={s.rootDir} onChange={(e) => set('rootDir', e.target.value)} placeholder={tr('по умолчанию: C:\\Users\\<вы>\\Downloads\\JobPanic', 'default: C:\\Users\\<you>\\Downloads\\JobPanic')} />

        <label>{tr('Папка мастер-резюме', 'Master resume folder')}</label>
        <input value={s.masterCvDir} onChange={(e) => set('masterCvDir', e.target.value)} placeholder={tr('по умолчанию: <корневая папка подач>\\masterCV', 'default: <applications root folder>\\masterCV')} />

        <label>{tr('Раздел Position в резюме: от скольких ключевых слов', 'Position section in the resume: from how many keywords')}</label>
        <input type="number" min={0} value={s.positionMinKeywords} onChange={(e) => set('positionMinKeywords', Number(e.target.value))} />
        <div className="hint">{tr('Если ключевых слов из вакансии меньше (или анализ решил, что резюме их и так покрывает), раздел не добавляется, а старый удаляется.', 'With fewer keywords from the vacancy (or when the analysis found the resume already covers them) the section is not added, and an old one is removed.')}</div>

        <label>
          <input type="checkbox" style={{ width: 'auto', marginRight: 8 }} checked={s.findSource} onChange={(e) => set('findSource', e.target.checked)} />
          {tr('Искать первоисточник вакансии (сайт компании или её система подбора)', 'Look for the original posting (the company site or its applicant tracking system)')}
        </label>
        <label>
          <input
            type="checkbox"
            style={{ width: 'auto', marginRight: 8 }}
            checked={s.sourceWebSearch}
            disabled={!s.findSource}
            onChange={(e) => set('sourceWebSearch', e.target.checked)}
          />
          {tr('Если не нашлось быстро, искать в интернете через Claude', 'If not found quickly, search the web with Claude')}
        </label>
        <div className="hint">{tr('Поиск в интернете занимает до минуты и тратит токены (в режиме API ещё и платные поисковые запросы).', 'The web search takes up to a minute and spends tokens (on the API also paid search requests).')}</div>

        <label>{tr('Модель для поиска в интернете', 'Model for the web search')}</label>
        <ModelSelect value={s.sourceModel} disabled={!s.findSource || !s.sourceWebSearch} onChange={(v) => set('sourceModel', v)} />
        <div className="hint">{tr('По умолчанию Haiku 5.5: найти сайт компании хватает дешёвой модели.', 'Default Haiku 5.5: a cheap model is enough to find a company site.')}</div>

        <div className="row" style={{ marginTop: 16, justifyContent: 'flex-start' }}>
          <button className="primary" type="submit">{tr('Сохранить', 'Save')}</button>
          <button type="button" onClick={checkCompanion}>{tr('Проверить companion', 'Check the companion')}</button>
          <button
            type="button"
            disabled={!s.hirifyKey}
            onClick={async () => {
              setStatus(tr('Проверяю ключ Hirify…', 'Checking the Hirify key…'));
              setStatus(await checkHirify(s.hirifyKey));
            }}
          >
            {tr('Проверить Hirify', 'Check Hirify')}
          </button>
        </div>
        {status && <p className="muted">{status}</p>}
      </form>
      <TelegramSettings />
    </div>
  );
}
