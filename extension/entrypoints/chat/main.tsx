import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { locale, tr } from '../../../shared/i18n.ts';
import { sumCosts, usd } from '../../../shared/price.ts';
import { type ChatQuestion, type ChatReply, type ChatState, OldBackground, chatState } from '../../lib/engine-client.ts';
import { useCompanionBack } from '../../lib/companion-back.ts';
import { ErrorBanner } from '../../lib/CopyForClaude.tsx';
import { useLang } from '../../lib/lang.ts';
import { mount } from '../../lib/mount.tsx';
import { logProblem, withDetails } from '../../lib/problems.ts';
import { BACKGROUND } from '../../lib/version.ts';
import { messageOf } from '../../../shared/problems.ts';

const ID = new URLSearchParams(location.search).get('id') ?? '';

/** A question asked from this page: its answer arrives piece by piece. */
interface Pending {
  question: string;
  text: string;
}

/** The chat about one analysis, from the browser to the API (no companion needed). */
function Chat() {
  useLang();
  const [state, setState] = useState<ChatState | null>(null);
  const [draft, setDraft] = useState('');
  const [pending, setPending] = useState<Pending | null>(null);
  const [error, setError] = useState('');
  const [old, setOld] = useState(false);
  const end = useRef<HTMLDivElement>(null);

  const fail = useCallback((e: unknown) => {
    void logProblem('chat page', e, { sessionId: ID });
    setOld(e instanceof OldBackground);
    setError(messageOf(e));
  }, []);
  const load = useCallback(
    () =>
      chatState(ID).then((s) => {
        setState(s);
        document.title = [tr('Чат', 'Chat'), s.title, s.company].filter(Boolean).join(' · ');
      }, fail),
    [fail],
  );
  useEffect(() => {
    load();
  }, [load]);
  const noData = !!state && state.hasKey && !state.ready && !state.error && state.offline;
  const off = useCompanionBack(noData, () => void load());
  // Asked from a page that was closed, or from another one: its answer comes into the saved chat.
  useEffect(() => {
    if (!state?.busy || pending) return;
    const t = setTimeout(load, 1500);
    return () => clearTimeout(t);
  }, [state, pending, load]);
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' });
  }, [state?.turns.length, pending?.text]);

  const send = () => {
    const question = draft.trim();
    if (!question || pending || !state || state.busy) return;
    setError('');
    setDraft('');
    setPending({ question, text: '' });
    const port = browser.runtime.connect({ name: 'chat' });
    let settled = false;
    const finish = (e?: unknown) => {
      if (settled) return;
      settled = true;
      port.disconnect();
      setPending(null);
      if (e !== undefined) {
        fail(e);
        setDraft((d) => d || question); // nothing typed is lost
      }
    };
    port.onMessage.addListener((m: ChatReply) => {
      if ('delta' in m) setPending((p) => p && { ...p, text: p.text + m.delta });
      else if ('turn' in m) {
        setState((s) => s && { ...s, turns: [...s.turns, m.turn] });
        finish();
      } else finish('old' in m ? new OldBackground(m.build) : withDetails(new Error(m.error), { logged: true }));
    });
    port.onDisconnect.addListener(() => {
      // The answer may have been saved all the same: read the chat again before saying it was not.
      finish(new Error(tr('Связь с фоновым процессом прервалась. Проверьте, нет ли ответа в чате, и спросите ещё раз.', 'The connection to the background was lost. Check whether the answer is in the chat, then ask again.')));
      load();
    });
    port.postMessage({ build: BACKGROUND, id: ID, question } satisfies ChatQuestion);
  };

  // What was asked here, else what kept the chat from its data.
  const shownError = error || (state && !state.ready && state.error);
  const errorBanner = shownError && <ErrorBanner message={shownError} reload={old} />;
  if (!state) return <main className="chat-page">{errorBanner || <p className="muted">{tr('Загружаю…', 'Loading…')}</p>}</main>;

  const total = sumCosts(state.turns.map((t) => t.costUsd));
  const blocked = !state.hasKey
    ? tr('Для чата в браузере нужен API-ключ: укажите его в настройках (⚙ в панели).', 'The chat in the browser needs an API key: set it in the settings (⚙ in the panel).')
    : !state.ready && !state.error
      ? state.offline
        ? off
          ? tr('Данных этого анализа ещё нет в браузере, а companion недоступен. Запустите companion: страница обновится сама.', 'The data of this analysis is not in the browser yet, and the companion is unavailable. Start the companion: the page updates by itself.')
          : tr('Связываюсь с companion…', 'Contacting the companion…')
        : tr('В папке этого анализа нет промпта или ответа модели: чат о нём невозможен.', 'This analysis has no saved prompt or answer: there is nothing to chat about.')
      : '';
  return (
    <main className="chat-page">
      <h1>{state.title || tr('Чат об анализе', 'Chat about the analysis')}</h1>
      <div className="muted">
        {state.company}
        {total !== null && total > 0 && <span title={tr('Все ответы этого чата', 'All answers of this chat')}> · {usd(total)}</span>}
      </div>
      {state.ready && !state.turns.length && !pending && (
        <p className="muted">
          {state.continues
            ? tr('Модель продолжит тот же разговор: она видит правила, вакансию и свой ответ. Файлы она не меняет, правку правил может только предложить.', 'The model goes on with the same conversation: it sees the rules, the vacancy and its answer. It cannot change files, only propose a change of the rules.')
            : tr('Этот анализ сделан через claude -p: модель увидит правила, вакансию и готовый отчёт, но начнёт новый разговор. Файлы она не меняет, правку правил может только предложить.', 'This analysis was made by claude -p: the model will see the rules, the vacancy and the finished report, but start a new conversation. It cannot change files, only propose a change of the rules.')}
        </p>
      )}
      {state.turns.map((t) => (
        <Fragment key={t.at}>
          <div className="msg mine">{t.question}</div>
          <div className="msg" title={`${t.model} · ${new Date(t.at).toLocaleString(locale())}`}>
            {t.text}
            {t.cut && <div className="muted small">{tr('Ответ обрезан по лимиту токенов.', 'The answer was cut off at the token limit.')}</div>}
          </div>
        </Fragment>
      ))}
      {pending && (
        <>
          <div className="msg mine">{pending.question}</div>
          <div className="msg">{pending.text || <span className="spinner-inline" />}</div>
        </>
      )}
      {!pending && state.busy && <p className="muted"><span className="spinner-inline" /> {tr('Ответ на прошлый вопрос ещё идёт…', 'The previous question is still being answered…')}</p>}
      {errorBanner}
      {blocked ? (
        <div className="banner warn">{blocked}</div>
      ) : state.ready && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            send();
          }}
        >
          <textarea
            autoFocus
            rows={3}
            value={draft}
            placeholder={tr('Почему такой ответ про AI? (Enter — отправить, Shift+Enter — новая строка)', 'Why this answer about AI? (Enter to send, Shift+Enter for a new line)')}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              // isComposing: Enter that only confirms an input method's text.
              if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
              e.preventDefault();
              send();
            }}
          />
          <button className="primary" type="submit" disabled={!draft.trim() || !!pending || state.busy}>{tr('Спросить', 'Ask')}</button>
        </form>
      )}
      <div ref={end} />
    </main>
  );
}

mount(<Chat />);
