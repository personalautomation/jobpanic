// The settings' Start tab: what is prepared ahead now, the Hirify queue by the companion (docs/hirify.md) and the
// application forms by the background (docs/forms.md). Read again every 5 s while it is on the screen.
import { type ReactNode, useEffect, useState } from 'react';
import { type FormsStatus, PREP_MIN_SCORE } from '../../shared/form-prep.ts';
import { AHEAD, AHEAD_LOW, type AheadStatus as QueueStatus } from '../../shared/hirify.ts';
import { locale, q, tr } from '../../shared/i18n.ts';
import { messageOf } from '../../shared/problems.ts';
import { aheadStatus } from './companion.ts';
import { formsStatus } from './engine-client.ts';
import { ON_PHONE } from './platform.ts';
import { logProblem } from './problems.ts';
import { loadSettings } from './settings.ts';

const EVERY_MS = 5000;
const time = (at: string) => new Date(at).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' });

/** Asked again EVERY_MS after each answer; an error is logged once until it answers again. */
function usePolled<T>(read: () => Promise<T>, what: string): { data?: T; error?: string } {
  const [state, setState] = useState<{ data?: T; error?: string }>({});
  useEffect(() => {
    let live = true;
    let failed = false;
    let timer: ReturnType<typeof setTimeout>;
    const next = async () => {
      try {
        const data = await read();
        failed = false;
        if (live) setState({ data });
      } catch (e) {
        if (!failed) void logProblem(what, e);
        failed = true;
        if (live) setState({ error: messageOf(e) });
      }
      if (live) timer = setTimeout(next, EVERY_MS);
    };
    void next();
    return () => ((live = false), clearTimeout(timer));
  }, []);
  return state;
}

function Block({ title, error, lines }: { title: string; error?: string; lines?: ReactNode[] }) {
  return (
    <>
      <b>{title}</b>
      <ul className="steps">
        {error ? <li className="bad">✗ {error}</li> : lines ? lines.filter(Boolean).map((l, i) => <li key={i}>{l}</li>) : <li className="muted">…</li>}
      </ul>
    </>
  );
}

function queueLines(d: QueueStatus): ReactNode[] {
  if (!d.settings) return [tr('Не работает: у companion ещё нет настроек. Нажмите «Сохранить».', 'Not working: the companion has no settings yet. Press “Save”.')];
  const missing = [!d.hirifyKey && tr('ключа Hirify', 'the Hirify key'), !d.telegram && 'Telegram'].filter(Boolean).join(', ');
  return [
    missing && tr(`Нет: ${missing}. Готовятся только письма с предложениями.`, `Missing: ${missing}. Only letters offering a job are prepared.`),
    d.error && <span className="error-text">{tr('Очередь не прочитана', 'The queue was not read')} ({time(d.error.at)}): {d.error.text}</span>,
    !d.readAt
      ? !d.error && tr('Очередь ещё не читалась после запуска companion (через минуту после него).', 'The queue is not read yet since the companion’s start (it is a minute after it).')
      : d.now
        ? `⏳ ${d.now.status === 'reading' ? tr('Читаю', 'Reading') : tr('Анализирую', 'Analysing')}: ${q(d.now.title)}`
        : tr('Сейчас ничего не анализируется.', 'Nothing is being analysed now.'),
    d.readAt && tr(`Готово впереди: ${d.ready} из ${d.next}. Всего не разобрано вами: ${d.open}.`, `Ready ahead: ${d.ready} of ${d.next}. Not decided by you in all: ${d.open}.`),
    d.failed > 0 && tr(`С ошибкой: ${d.failed} (ближайшие пробуются снова сами, всего до 4 попыток, остальные — когда окно Hirify покажет вакансию).`, `Failed: ${d.failed} (the next ones are tried again by themselves, up to 4 tries in all, the others when the Hirify window shows the vacancy).`),
    <span className="hint">
      {tr(`Когда впереди остаётся ${AHEAD_LOW} готовых (с ошибкой тоже считаются), анализируется следующая пачка, до ${AHEAD}.`, `Once ${AHEAD_LOW} ready ones (failed ones count too) are left ahead, the next batch is analysed, up to ${AHEAD}.`)}
      {d.readAt && ` ${tr('Очередь прочитана в', 'The queue was read at')} ${time(d.readAt)}.`}
    </span>,
  ];
}

function formLines(d: FormsStatus): ReactNode[] {
  const { ready, contacts, noform, skipped, failed } = d.counts;
  const more = d.waiting.length > 3 ? tr(` и ещё ${d.waiting.length - 3}`, ` and ${d.waiting.length - 3} more`) : '';
  return [
    d.now ? `⏳ ${tr('Готовлю форму', 'Preparing the form')}: ${q(d.now)}` : tr('Сейчас ничего не готовится.', 'Nothing is being prepared now.'),
    d.waiting.length
      ? tr(`Ждут: ${d.waiting.length}`, `Waiting: ${d.waiting.length}`) + ` (${d.waiting.slice(0, 3).map(q).join(', ')}${more})`
      : tr('В очереди форм нет.', 'No forms are waiting.'),
    d.companionOff && tr('Companion выключен, а ответы даёт он: формы ждут его.', 'The companion is off and it gives the answers: the forms wait for it.'),
    tr(
      `Всего: готово ${ready}, только контакты ${contacts}, форма не найдена ${noform}, пропущено ${skipped}, с ошибкой ${failed}.`,
      `In all: ready ${ready}, only contacts ${contacts}, no form found ${noform}, skipped ${skipped}, failed ${failed}.`,
    ),
    <span className="hint">
      {tr(`Форма готовится после анализа, при оценке выше ${PREP_MIN_SCORE} или если вы подаётесь.`, `A form is prepared after the analysis, with a score above ${PREP_MIN_SCORE} or when you apply.`)}
      {d.nextAt && ` ${tr('Следующая проверка в', 'The next check is at')} ${time(d.nextAt)}.`}
    </span>,
  ];
}

export function AheadStatus() {
  return (
    <>
      <h3>{tr('Подготовка заранее', 'Prepared ahead')}</h3>
      <Queue />
      {!ON_PHONE && <Forms />}
    </>
  );
}

function Queue() {
  const { data, error } = usePolled(async () => aheadStatus(await loadSettings()), 'queue status not read');
  return <Block title={tr('Анализ очереди Hirify', 'The Hirify queue’s analysis')} error={error} lines={data && queueLines(data)} />;
}
/** Prepared by the laptop's browser only. */
function Forms() {
  const { data, error } = usePolled(formsStatus, 'forms status not read');
  return <Block title={tr('Формы работодателей', 'The employers’ forms')} error={error} lines={data && formLines(data)} />;
}
