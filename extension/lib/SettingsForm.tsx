import { logProblem } from './problems.ts';
import { messageOf } from '../../shared/problems.ts';
import { saveForMove } from './transfer.ts';
import { ON_PHONE } from './platform.ts';
import { type ReactNode, useEffect, useState } from 'react';
import { type Lang, setLang, tr } from '../../shared/i18n.ts';
import { type UserConfig, configProblems, isConfig } from '../../shared/config.ts';
import { HIRIFY_MCP, checkHirify } from './hirify.ts';
import { type Settings, loadSettings, saveSettings } from './settings.ts';
import { companionUp, configFromCompanion, pushSettings } from './companion.ts';
import { syncMemory } from './engine-client.ts';
import { AheadStatus } from './AheadStatus.tsx';
import { GmailSettings } from './GmailSettings.tsx';
import { TelegramSettings } from './TelegramSettings.tsx';
import { BUILT_IN_CONFIG, loadUserConfig, saveUserConfig, storedConfig } from './user-config.ts';
import { Field, Flag, MailEditor, ProfileEditor, ResumesEditor } from './ConfigEditor.tsx';

const models = (): [id: string, label: string][] => [
  ['claude-haiku-5-5', `Haiku 5.5 — $0.10 / $0.50 ${tr('за 1M токенов', 'per 1M tokens')}`],
  ['claude-sonnet-5-6', 'Sonnet 5.6 — $2 / $10'],
  ['claude-opus-5-6', 'Opus 5.6 — $4 / $20'],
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

const TABS = ['start', 'access', 'profile', 'resumes', 'mail', 'models'] as const;
type Tab = (typeof TABS)[number];
const tabName = (t: Tab): string =>
  ({
    start: tr('Начало', 'Start'),
    access: tr('Доступ', 'Access'),
    profile: tr('Профиль и фильтры', 'Profile and filters'),
    resumes: tr('Резюме', 'Resumes'),
    mail: tr('Почта и подачи', 'Mail and applications'),
    models: tr('Модели и папки', 'Models and folders'),
  })[t];

const REPO = 'https://github.com/personalautomation/jobpanic';
const QUICK_START = `${REPO}/blob/main/docs/quick-start.md`;

/** The last step of the wizard: how to use it, in five lines. */
function QuickStart() {
  return (
    <>
      <p>{tr('Как пользоваться:', 'How to use it:')}</p>
      <ol>
        <li>{tr('Откройте страницу вакансии и нажмите значок JobPanic: справа откроется панель с анализом.', 'Open a vacancy’s page and click the JobPanic icon: the panel on the right shows the analysis.')}</li>
        <li>{tr('Строки — ваши вопросы: красная — фильтр не пройден, оранжевая — можно подаваться. Кольцо у названия — общая оценка.', 'The lines are your questions: red is a failed filter, orange means you may apply anyway. The ring by the title is the overall score.')}</li>
        <li>{tr('Нажмите на строку резюме: companion сделает копию мастер-резюме под вакансию и откроет её в Word с правками.', 'Click the resume’s line: the companion makes a copy of the master resume for the vacancy and opens it in Word with the edits.')}</li>
        <li>{tr('Отметьте «Отклик отправлен»: вакансия появится на дашборде (значок JobPanic на пустой вкладке), письма о ней найдёт проверка почты.', 'Mark “Application sent”: the vacancy appears on the dashboard (the JobPanic icon on an empty tab), and the mail check finds its letters.')}</li>
        <li>{tr('Не согласны с моделью — выделите текст и нажмите правую кнопку: так копится материал для улучшения правил.', 'Disagree with the model: select the text and right-click; this collects what improves the rules.')}</li>
      </ol>
      <p>
        <a href={QUICK_START} target="_blank" rel="noreferrer">{tr('Подробнее: быстрый старт', 'More: the quick start')}</a>
      </p>
    </>
  );
}

type Health = { state: 'checking' } | { state: 'ok'; text: string } | { state: 'bad'; text: string };

/** Asks the companion for /health: the state shown on the Start tab and by "Check the companion". */
async function companionHealth(s: Settings): Promise<Exclude<Health, { state: 'checking' }>> {
  const url = s.companionUrl.replace(/\/$/, '') + '/health';
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(5000) });
    const d = await r.json().catch(() => ({}));
    if (r.status === 403)
      return {
        state: 'bad',
        text: tr(
          `Companion отвечает, но не пускает это расширение (${d.error ?? 'HTTP 403'}). В WSL удалите ~/.config/jobpanic/allowed-origins.json, чтобы привязать заново.`,
          `The companion answers but does not let this extension in (${d.error ?? 'HTTP 403'}). In WSL delete ~/.config/jobpanic/allowed-origins.json to pin it again.`,
        ),
      };
    if (!r.ok || !d.sessionsDir) return { state: 'bad', text: tr(`Companion по адресу ${url} ответил не так: ${d.error ?? `HTTP ${r.status}`}.`, `The companion at ${url} gave an unexpected answer: ${d.error ?? `HTTP ${r.status}`}.`) };
    return { state: 'ok', text: tr(`Companion работает (${url}). Логи по умолчанию: ${d.sessionsDir}`, `The companion works (${url}). Default logs: ${d.sessionsDir}`) };
  } catch (e) {
    const why = e instanceof Error ? (e.name === 'TimeoutError' ? tr('нет ответа за 5 с', 'no answer in 5 s') : e.message) : String(e);
    return {
      state: 'bad',
      text: tr(`Companion не отвечает (${url}): ${why}. В WSL: systemctl --user status jobpanic-companion`, `The companion does not answer (${url}): ${why}. In WSL: systemctl --user status jobpanic-companion`),
    };
  }
}

/** One line of the Start tab: done or not, and the tab that does it. */
function Step({ ok, children, go }: { ok: boolean | undefined; children: ReactNode; go?: () => void }) {
  return (
    <li className={ok === undefined ? 'muted' : ok ? 'good' : 'bad'}>
      {ok === undefined ? '…' : ok ? '✓' : '✗'} {children}
      {go && !ok && (
        <button type="button" className="link" onClick={go}>
          {tr('Настроить', 'Set up')} →
        </button>
      )}
    </li>
  );
}

/** The configuration as a file: to keep, to move to another computer, to share questions with somebody. */
function ConfigFile({ c, set, setStatus }: { c: UserConfig; set: (c: UserConfig) => void; setStatus: (s: string) => void }) {
  return (
    <div className="row" style={{ justifyContent: 'flex-start' }}>
      <button
        type="button"
        onClick={() => {
          const a = document.createElement('a');
          a.href = URL.createObjectURL(new Blob([JSON.stringify(c, null, 2)], { type: 'application/json' }));
          a.download = 'jobpanic.json';
          a.click();
          URL.revokeObjectURL(a.href);
        }}
      >
        {tr('Выгрузить', 'Export')}
      </button>
      <label className="button">
        {tr('Загрузить…', 'Import…')}
        <input
          type="file"
          accept=".json,application/json"
          hidden
          onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (!file) return;
            try {
              const read: unknown = JSON.parse(await file.text());
              if (!isConfig(read)) throw new Error('not a configuration');
              set(read);
              setStatus(tr('Конфигурация загружена из файла: проверьте и нажмите «Сохранить».', 'The configuration is loaded from the file: check it and press “Save”.'));
            } catch {
              setStatus(tr('Это не файл конфигурации JobPanic.', 'This is not a JobPanic configuration file.'));
            }
          }}
        />
      </label>
      <button
        type="button"
        onClick={() => {
          if (!confirm(tr('Вернуть встроенные вопросы, профиль и резюме? Ваши правки пропадут после «Сохранить».', 'Go back to the built-in questions, profile and resumes? Your edits go once you press “Save”.'))) return;
          set(BUILT_IN_CONFIG);
          setStatus(tr('Встроенная конфигурация: нажмите «Сохранить», чтобы она заменила вашу.', 'The built-in configuration: press “Save” to have it replace yours.'));
        }}
      >
        {tr('Сбросить', 'Reset')}
      </button>
    </div>
  );
}

/**
 * The settings: the options page, and the dashboard's settings page (#settings). The extension's own settings (keys,
 * models, folders) and the user's configuration (docs/config.md: profile, questions, resumes, Gmail label) on tabs, saved
 * together. On the options page (`standalone`) the page follows the language picked at once; on the dashboard the
 * language changes when saved (useLang there).
 */
export function SettingsForm({ standalone = false }: { standalone?: boolean }) {
  const [s, setS] = useState<Settings | null>(null);
  const [c, setC] = useState<UserConfig | null>(null);
  // The configuration as loaded or last saved: saved again only when edited (a new object: every edit makes one).
  const [saved, setSaved] = useState<UserConfig | null>(null);
  const [tab, setTab] = useState<Tab>(() => (standalone && TABS.find((t) => location.hash === `#${t}`)) || 'start'); // options.html#access: lib/GmailHint.tsx
  const [status, setStatus] = useState('');
  const [problems, setProblems] = useState<string[]>([]);
  const [health, setHealth] = useState<Health>({ state: 'checking' });
  // The first-run wizard: the same fields, a step at a time (options.html#wizard, opened on install).
  const [wizard, setWizard] = useState(() => standalone && location.hash === '#wizard');
  const [step, setStep] = useState(0);
  useEffect(() => {
    void (async () => {
      // The wizard after a reinstall: the configuration on the disk first, or its built-in example would replace it.
      if (wizard) await loadSettings().then(configFromCompanion).catch(() => undefined);
      return Promise.all([loadSettings(), loadUserConfig()]);
    })().then(([settings, config]) => {
      setS(settings);
      setC(config);
      setSaved(config);
      void companionUp(settings).then(() => companionHealth(settings)).then(setHealth);
    });
  }, []);
  if (!s || !c || !saved) return null;
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setS({ ...s, [k]: v });
  const setConfig = (next: UserConfig) => (setC(next), setProblems([]));
  if (standalone) {
    // The page follows the language picked here at once (it is saved with the rest on Save).
    setLang(s.uiLanguage);
    document.documentElement.lang = s.uiLanguage;
    document.title = `JobPanic: ${tr('настройки', 'settings')}`;
  }
  const edited = c !== saved;

  /** True when saved. */
  const save = async (): Promise<boolean> => {
    try {
      return await saveAll();
    } catch (e) {
      void logProblem('settings not saved', e);
      setStatus(tr('Не сохранено: ошибка браузера, она записана в журнал проблем.', 'Not saved: a browser error, written to the problem log.'));
      return false;
    }
  };
  const saveAll = async () => {
    if (edited) {
      const found = configProblems(c);
      if (found.length) {
        setProblems(found);
        setStatus(tr('Не сохранено: исправьте конфигурацию.', 'Not saved: fix the configuration.'));
        return false;
      }
    }
    await saveSettings(s);
    if (edited) {
      // The sites' rules added in the panel («Неверно») since this page loaded stay, unless they were edited here.
      const own = JSON.stringify(c.urlRules) === JSON.stringify(saved.urlRules) ? (await storedConfig())?.urlRules : undefined;
      const next = own ? { ...c, urlRules: own } : c;
      await saveUserConfig(next);
      setC(next);
      setSaved(next);
    }
    setStatus(edited ? tr('Сохранено. Вопросы действуют с следующего анализа.', 'Saved. The questions apply from the next analysis.') : tr('Сохранено.', 'Saved.'));
    // The companion keeps the settings for the Hirify queue it prepares ahead, the configuration on the disk; off, it
    // gets them at the next sync.
    void pushSettings(s).catch((e) => logProblem('settings not sent to the companion', e));
    if (edited) void syncMemory();
    return true;
  };

  const go = (t: Tab) => () => setTab(t);
  const keyOk = s.provider === 'subscription' || !!s.apiKey;
  const companionOk = health.state === 'checking' ? undefined : health.state === 'ok';

  const language = (
      <Field label={tr('Язык интерфейса', 'Interface language')} help={tr('Панель, настройки, отчёт и обоснования модели в новых анализах. Повторная вакансия показывается из истории на языке того анализа: ↻ Проанализировать заново.', 'The panel, settings, report and the model’s justifications in new analyses. A repeat vacancy is shown from history in that analysis’s language: ↻ Analyse again.')}>
        <select value={s.uiLanguage} onChange={(e) => set('uiLanguage', e.target.value as Lang)}>
          <option value="ru">Русский</option>
          <option value="en">English</option>
        </select>
      </Field>
  );

  const pages: Record<Tab, ReactNode> = {
    start: (
      <>
        {language}
        <div className="row" style={{ justifyContent: 'flex-start' }}>
          <button type="button" onClick={() => (setStep(0), setWizard(true))}>{tr('Мастер настройки', 'Setup wizard')}</button>
          <a href={QUICK_START} target="_blank" rel="noreferrer">{tr('Быстрый старт', 'Quick start')}</a>
          <a href={`${REPO}/wiki`} target="_blank" rel="noreferrer">{tr('GitHub: установка, wiki, обновления', 'GitHub: install, wiki, updates')}</a>
        </div>
        <h3>{tr('Что готово', 'What is ready')}</h3>
        <ul className="steps">
          <Step ok={keyOk} go={go('access')}>
            {s.provider === 'api' ? tr('Ключ Anthropic API', 'The Anthropic API key') : tr('Подписка Claude (через companion)', 'The Claude subscription (through the companion)')}
          </Step>
          <Step ok={companionOk} go={go('access')}>
            {tr('Companion: резюме в Word, почта, Telegram, папки подач', 'The companion: resumes in Word, mail, Telegram, application folders')}
            {health.state !== 'checking' && <div className="hint">{health.text}</div>}
          </Step>
          <Step ok={!!c.profile.trim()} go={go('profile')}>
            {tr('Профиль: кто вы и какие роли ваши', 'The profile: who you are and which roles are yours')}
          </Step>
          <Step ok={c.templates.every((t) => t.folder.trim())} go={go('resumes')}>
            {tr(`Мастер-резюме: ${c.templates.map((t) => t.label).join(', ')}`, `Master resumes: ${c.templates.map((t) => t.label).join(', ')}`)}
          </Step>
        </ul>
        <AheadStatus />
        <Field
          label={tr('Файл конфигурации', 'The configuration file')}
          help={tr(
            'Профиль, вопросы, резюме и ярлык Gmail хранятся в <корневая папка подач>\\config\\jobpanic.json и в браузере; при синхронизации побеждает более новая копия. Выгрузите файл, чтобы перенести настройки или поделиться вопросами.',
            'The profile, questions, resumes and Gmail label are kept in <applications root folder>\\config\\jobpanic.json and in the browser; the newer copy wins at each sync. Export the file to move your setup or share your questions.',
          )}
        >
          <ConfigFile c={c} set={setConfig} setStatus={setStatus} />
        </Field>
        <p className="hint">
          {tr(
            'JobPanic ничего не собирает: нет аналитики, счётчиков и своих серверов. Всё хранится на вашем компьютере: в браузере и в корневой папке подач. Текст вакансии уходит только в Claude (по вашему ключу API или подписке), ключ Hirify только в Hirify и вашему companion на этом компьютере, письма Gmail читает ваш Claude (с ключом API их берёт ваш companion через ваш вход в Google), отклик в Telegram уходит только по вашей кнопке. Поиск первоисточника (вкладка «Почта и подачи») спрашивает открытые списки вакансий сайтов подбора по названию компании и открывает страницы-кандидаты в фоновых вкладках. Пока панель открыта на поиске вакансий LinkedIn, публичные страницы вакансий из списка читаются без вашего входа, а тексты уходят в Claude; в фоновых вкладках под вашим входом они открываются только по вашей кнопке. Для вакансий с баллом выше 50 и тех, на которые вы откликаетесь (не LinkedIn), форма отклика готовится заранее: страница работодателя открывается в фоновой вкладке, её текст и вопросы формы с вашими «Ответами для форм», профилем и резюме уходят в Claude; форма заполняется, только когда вы откроете её с панелью, и никогда не отправляется сама.',
            'JobPanic collects nothing: no analytics, no counters, no servers of its own. Everything is stored on your computer: in the browser and in the applications root folder. The vacancy text goes only to Claude (with your API key or subscription), the Hirify key only to Hirify and to your companion on this computer, Gmail letters are read by your own Claude (with an API key your companion fetches them with your Google login), and an application in Telegram goes only on your click. The original posting search (tab “Mail and applications”) asks the public job lists of job sites by the company’s name and opens candidate pages in background tabs. While the panel is open on LinkedIn’s job search, the public pages of the vacancies listed are read without your login and their texts go to Claude; they open in background tabs with your login only on your click. For vacancies scoring above 50 and those you are applying to (not LinkedIn) the application form is prepared ahead: the employer’s page is opened in a background tab, its text and the form’s questions go to Claude with your “Answers for application forms”, profile and resumes; the form is filled in only when you open it with the panel, and never sent by itself.',
          )}
        </p>
      </>
    ),
    access: (
      <>
        <Field
          label={tr('Как вызывать Claude', 'How to call Claude')}
          help={tr(
            'Ключ API: всё идёт по ключу, подписка не используется; анализ работает и без companion, оплата за токены. Почте нужен свой вход в Google (ниже). Подписка: анализ и почту делает companion через claude -p, без отдельной оплаты.',
            'API key: everything goes by the key, the subscription is not used; the analysis works without the companion, paid per token. Mail needs its own Google login (below). Subscription: the companion does the analysis and the mail with claude -p, at no extra cost.',
          )}
        >
          <select value={s.provider} onChange={(e) => set('provider', e.target.value as Settings['provider'])}>
            <option value="subscription">{tr('Подписка (claude -p в WSL)', 'Subscription (claude -p in WSL)')}</option>
            <option value="api">{tr('Anthropic API (ключ)', 'Anthropic API (key)')}</option>
          </select>
        </Field>
        {s.provider === 'api' && (
          <Field
            label={tr('API-ключ', 'API key')}
            help={tr(
              'Создайте на console.anthropic.com. Хранится локально в Chrome. Расширение отправляет его в Anthropic API напрямую, а для запросов, которые делает companion, и в companion на localhost.',
              'Create it at console.anthropic.com. Stored locally in Chrome. The extension sends it to the Anthropic API directly and, for the calls the companion makes, to the companion on localhost.',
            )}
          >
            <input type="password" value={s.apiKey} onChange={(e) => set('apiKey', e.target.value)} placeholder="sk-ant-..." />
          </Field>
        )}
        <Field
          label={tr('Адрес companion', 'Companion address')}
          help={tr('Локальная программа рядом с расширением: Word, почта, Telegram, папки. По умолчанию http://localhost:7878.', 'The local program beside the extension: Word, mail, Telegram, folders. Default http://localhost:7878.')}
        >
          <div className="row" style={{ flexWrap: 'nowrap' }}>
            <input value={s.companionUrl} onChange={(e) => set('companionUrl', e.target.value)} />
            <button
              type="button"
              onClick={async () => {
                setHealth({ state: 'checking' });
                setStatus(tr('Проверяю companion…', 'Checking the companion…'));
                const h = await companionHealth(s);
                setHealth(h);
                setStatus(h.text);
              }}
            >
              {tr('Проверить', 'Check')}
            </button>
          </div>
        </Field>
        {s.provider === 'api' ? (
          <p className="hint">{tr('«Продолжить в Claude» открывает Claude Code в Windows Terminal с этим ключом: Claude для Windows работает только по подписке.', '“Continue in Claude” opens Claude Code in Windows Terminal with this key: Claude for Windows works only by the subscription.')}</p>
        ) : (
          <Field label={tr('Где продолжать диалог', 'Where to continue the chat')} help={tr('Куда открывается «Продолжить в Claude» для правки правил по анализу.', 'Where “Continue in Claude” opens, to change the rules after an analysis.')}>
            <select value={s.continueTarget} onChange={(e) => set('continueTarget', e.target.value as Settings['continueTarget'])}>
              <option value="desktop">{tr('Claude для Windows (вкладка Code)', 'Claude for Windows (Code tab)')}</option>
              <option value="terminal">{tr('Windows Terminal (Claude Code в WSL)', 'Windows Terminal (Claude Code in WSL)')}</option>
            </select>
          </Field>
        )}
        <Field
          label={tr('API-ключ Hirify', 'Hirify API key')}
          help={
            <>
              {tr('Создайте ключ в разделе API на странице ', 'Create a key in the API section of ')}
              <a href="https://hirify.me/account/mcp-api" target="_blank" rel="noreferrer">hirify.me/account/mcp-api</a>
              {tr(
                '. Хранится локально в Chrome и у вашего companion (он заранее читает и анализирует очередь Hirify), отправляется только в Hirify. С ключом на страницах вакансий Hirify в панели есть кнопка «Открыть оригинал»; первоисточник там сам больше не ищется. Без Hirify оставьте пустым.',
                '. Stored locally in Chrome and by your companion (it reads and analyses the Hirify queue ahead), sent only to Hirify. With a key the panel has the button “Open the original” on Hirify’s vacancy pages; the original posting is no longer searched for there by itself. Without Hirify leave it empty.',
              )}
            </>
          }
        >
          <div className="row" style={{ flexWrap: 'nowrap' }}>
            <input type="password" autoComplete="off" value={s.hirifyKey} onChange={(e) => set('hirifyKey', e.target.value.trim())} />
            <button
              type="button"
              disabled={!s.hirifyKey}
              onClick={async () => {
                setStatus(tr('Проверяю ключ Hirify…', 'Checking the Hirify key…'));
                setStatus(await checkHirify(s.hirifyKey));
              }}
            >
              {tr('Проверить', 'Check')}
            </button>
          </div>
        </Field>
        <Field
          label={tr('Адрес Hirify MCP (для Claude)', 'Hirify MCP address (for Claude)')}
          help={tr(
            'Плагину MCP не нужен, ключ здесь не вводится. Чтобы Claude сам работал с Hirify: на странице Hirify выберите In the browser → Claude, затем в Claude откройте Settings → Connectors → Add custom connector, вставьте адрес и войдите в Hirify.',
            'The extension does not need MCP, and there is no key to enter here. To let Claude work with Hirify: on the Hirify page choose In the browser → Claude, then in Claude open Settings → Connectors → Add custom connector, paste the address and sign in to Hirify.',
          )}
        >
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
        </Field>
      </>
    ),
    profile: <ProfileEditor c={c} set={setConfig} saved={saved} />,
    resumes: (
      <>
        <ResumesEditor c={c} set={setConfig} saved={saved} />
        <Field
          label={tr('Раздел Position в резюме: если в резюме нет больше стольких специфических слов вакансии', 'Position section in the resume: when the resume lacks more than this many specific keywords')}
          help={tr('Считаются только слова именно этой вакансии (инструменты, методы, сертификаты, отрасль), которых в резюме нет ни прямо, ни синонимом. Если их не больше, раздел не добавляется, а старый удаляется.', 'Only words specific to the vacancy count (tools, methods, certifications, the domain) that the resume has neither literally nor as a synonym. With no more of them than this the section is not added, and an old one is removed.')}
        >
          <input type="number" min={0} value={s.positionMinKeywords} onChange={(e) => set('positionMinKeywords', Number(e.target.value))} />
        </Field>
      </>
    ),
    mail: (
      <>
        <MailEditor c={c} set={setConfig} />
        <h3>{tr('Первоисточник вакансии', 'The original posting')}</h3>
        <Flag checked={s.findSource} onChange={(v) => set('findSource', v)}>
          {tr('Искать первоисточник вакансии (сайт компании или её система подбора)', 'Look for the original posting (the company site or its applicant tracking system)')}
        </Flag>
        <Flag checked={s.sourceWebSearch} disabled={!s.findSource} onChange={(v) => set('sourceWebSearch', v)}>
          {tr('Если не нашлось быстро, искать в интернете через Claude', 'If not found quickly, search the web with Claude')}
        </Flag>
        <div className="hint">{tr('Поиск в интернете занимает до минуты и тратит токены (в режиме API ещё и платные поисковые запросы).', 'The web search takes up to a minute and spends tokens (on the API also paid search requests).')}</div>
      </>
    ),
    models: (
      <>
        <Field label={tr('Модель для анализа вакансии', 'Model for the vacancy analysis')} help={tr('По умолчанию Sonnet 5.6. Opus 5.6 точнее и вдвое дороже.', 'Default Sonnet 5.6. Opus 5.6 is more accurate and twice the price.')}>
          <ModelSelect value={s.model} onChange={(v) => set('model', v)} />
        </Field>
        <Field label={tr('Глубина размышлений (effort)', 'Thinking depth (effort)')} help={tr('Выше — точнее, дольше и дороже. Обычно хватает medium.', 'Higher is more accurate, slower and dearer. Medium is usually enough.')}>
          <select value={s.effort} onChange={(e) => set('effort', e.target.value as Settings['effort'])}>
            {(['low', 'medium', 'high', 'xhigh', 'max'] as const).map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </Field>
        <Field label={tr('Модель для поиска в интернете', 'Model for the web search')} help={tr('По умолчанию Haiku 5.5: найти сайт компании хватает дешёвой модели.', 'Default Haiku 5.5: a cheap model is enough to find a company site.')}>
          <ModelSelect value={s.sourceModel} disabled={!s.findSource || !s.sourceWebSearch} onChange={(v) => set('sourceModel', v)} />
        </Field>
        <Field
          label={tr('Корневая папка подач', 'Applications root folder')}
          help={tr('Здесь папка каждой подачи, логи анализов (sessions), конфигурация (config) и мастер-резюме (masterCV). Подходят пути C:\\..., \\\\wsl.localhost\\Ubuntu\\... и Linux-пути.', 'Each application’s folder, the analysis logs (sessions), the configuration (config) and the master resumes (masterCV) are here. Paths like C:\\..., \\\\wsl.localhost\\Ubuntu\\... and Linux paths work.')}
        >
          <input value={s.rootDir} onChange={(e) => set('rootDir', e.target.value)} placeholder={tr('по умолчанию: C:\\Users\\<вы>\\Downloads\\JobPanic', 'default: C:\\Users\\<you>\\Downloads\\JobPanic')} />
        </Field>
        <Field label={tr('Папка мастер-резюме', 'Master resume folder')} help={tr('В ней по папке на шаблон (вкладка «Резюме»), в каждой один .docx.', 'One folder a template in it (tab “Resumes”), one .docx in each.')}>
          <input value={s.masterCvDir} onChange={(e) => set('masterCvDir', e.target.value)} placeholder={tr('по умолчанию: <корневая папка подач>\\masterCV', 'default: <applications root folder>\\masterCV')} />
        </Field>
        <Field label={tr('Папка логов сессий', 'Session log folder')} help={tr('Логи каждого анализа: по ним улучшаются правила.', 'The log of each analysis: the rules are improved from them.')}>
          <input value={s.sessionsDir} onChange={(e) => set('sessionsDir', e.target.value)} placeholder={tr('по умолчанию: <корневая папка подач>\\sessions', 'default: <applications root folder>\\sessions')} />
        </Field>
        {!ON_PHONE && <MoveExtension />}
      </>
    ),
  };

  // Google's login comes back to the companion on the laptop: not from the phone.
  const logins = <>{s.provider === 'api' && !ON_PHONE && <GmailSettings />}<TelegramSettings /></>;

  if (wizard) {
    const steps: [title: string, body: ReactNode][] = [
      [tr('Язык', 'Language'), <>{language}<p className="hint">{tr('Мастер проведёт по главному: как вызывать Claude, кто вы, ваши вопросы к вакансии и ваши резюме. Всё можно поменять потом в настройках.', 'The wizard walks through the essentials: how to call Claude, who you are, your questions to a vacancy and your resumes. All of it can be changed later in the settings.')}</p></>],
      [tabName('access'), pages.access],
      [tr('О себе', 'About you'), <ProfileEditor c={c} set={setConfig} saved={saved} part="about" />],
      [
        tr('Вопросы к вакансии', 'Questions to a vacancy'),
        <>
          <p className="hint">
            {Date.parse(saved.changedAt) === 0
              ? tr('Здесь вопросы автора JobPanic (руководитель проектов в Лиссабоне). Поправьте их под себя или оставьте: каждый вопрос — строка в панели.', 'These are the questions of JobPanic’s author (a project manager in Lisbon). Adapt them to yourself or keep them: each question is a line in the panel.')
              : tr('Ваши вопросы: каждый — строка в панели.', 'Your questions: each is a line in the panel.')}
          </p>
          <ProfileEditor c={c} set={setConfig} saved={saved} part="questions" />
        </>,
      ],
      [tabName('resumes'), pages.resumes],
      [tr('Готово', 'Done'), <QuickStart />],
    ];
    const last = step === steps.length - 1;
    return (
      <div className="settings wizard">
        <h2>JobPanic: {tr('настройка', 'setup')}</h2>
        <ol className="wizard-steps">
          {steps.map(([title], i) => (
            <li key={title} className={i === step ? 'active' : i < step ? 'done' : ''}>{title}</li>
          ))}
        </ol>
        <form onSubmit={(e) => e.preventDefault()}>
          {steps[step]![1]}
          <div className="save-bar">
            <button type="button" disabled={step === 0} onClick={() => setStep(step - 1)}>← {tr('Назад', 'Back')}</button>
            {last ? (
              <button
                className="primary"
                type="button"
                onClick={async () => {
                  if (!(await save())) return;
                  if (location.hash === '#wizard') history.replaceState(null, '', location.pathname);
                  setWizard(false);
                }}
              >
                {tr('Сохранить и закончить', 'Save and finish')}
              </button>
            ) : (
              <button className="primary" type="button" onClick={() => setStep(step + 1)}>{tr('Далее', 'Next')} →</button>
            )}
            {status && <span className="muted">{status}</span>}
          </div>
          {problems.length > 0 && (
            <ul className="problems">
              {problems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          )}
        </form>
        {step === 1 && logins}
      </div>
    );
  }

  return (
    <div className="settings">
      {standalone && <h2>JobPanic: {tr('настройки', 'settings')}</h2>}
      <nav className="tabs">
        {TABS.map((t) => (
          <button key={t} type="button" className={t === tab ? 'active' : ''} onClick={() => setTab(t)}>
            {tabName(t)}
          </button>
        ))}
      </nav>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        {pages[tab]}
        <div className="save-bar">
          <button className="primary" type="submit">{tr('Сохранить', 'Save')}</button>
          {edited && <span className="muted">{tr('конфигурация изменена', 'the configuration is edited')}</span>}
          {status && <span className="muted">{status}</span>}
        </div>
        {problems.length > 0 && (
          <ul className="problems">
            {problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        )}
      </form>
      {/* Its own buttons act at once, outside the form's Save. */}
      {tab === 'access' && logins}
    </div>
  );
}

/** Before the extension's folder moves (Chrome then sees another extension): its data waits with the companion (lib/transfer.ts). */
function MoveExtension() {
  const [msg, setMsg] = useState('');
  const save = async () => {
    setMsg('…');
    try {
      const n = await saveForMove();
      setMsg(tr(`✓ сохранено записей: ${n}. Теперь перенесите папку и загрузите расширение оттуда: оно возьмёт их само.`, `✓ ${n} records saved. Now move the folder and load the extension from there: it takes them by itself.`));
    } catch (e) {
      void logProblem('browser data not saved for a move', e);
      setMsg(tr(`Не сохранено: ${messageOf(e)}`, `Not saved: ${messageOf(e)}`));
    }
  };
  return (
    <Field
      label={tr('Перенос расширения', 'Moving the extension')}
      help={tr('Перед тем как перенести папку расширения в другое место или поставить его заново: Chrome увидит другое расширение, с пустой памятью. Кнопка оставляет у companion всё, что расширение хранит (настройки и ключи, копию истории, очереди, отзывы); новое при установке возьмёт это само, и копия удалится.', 'Before moving the extension’s folder elsewhere or installing it again: Chrome will see another extension, with empty storage. The button leaves everything the extension keeps with the companion (settings and keys, the history’s copy, queues, feedback); the new one takes it at its install, and the copy is deleted.')}
    >
      <button onClick={() => void save()}>{tr('Сохранить данные для переноса', 'Save the data for a move')}</button>
      {msg && <span className="muted small"> {msg}</span>}
    </Field>
  );
}
