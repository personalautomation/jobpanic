// The editor of the user's configuration (docs/config.md): the settings' tabs "Profile and filters", "Resumes" and
// "Mail" show their parts of it. It edits a copy; SettingsForm saves it (saveUserConfig) with the settings.
import { type ReactNode, useState } from 'react';
import { type Filter, type Question, type ResumeTemplate, type Text, type UserConfig, ID_PATTERN, freeId } from '../../shared/config.ts';
import { tr } from '../../shared/i18n.ts';

export type SetConfig = (c: UserConfig) => void;

/** A label with a "?" that opens its hint under the field. */
export function Field({ label, help, children }: { label: ReactNode; help?: ReactNode; children?: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="field">
      <label>
        {label}
        {help && (
          <button type="button" className="help" aria-expanded={open} title={tr('Подсказка', 'Hint')} onClick={() => setOpen(!open)}>
            ?
          </button>
        )}
      </label>
      {children}
      {help && open && <div className="hint">{help}</div>}
    </div>
  );
}

/** A text in both interface languages, side by side. */
function TextPair({ value, onChange, placeholder }: { value: Text; onChange: (t: Text) => void; placeholder?: Text }) {
  return (
    <div className="pair">
      <input value={value.ru} placeholder={placeholder?.ru ?? 'по-русски'} onChange={(e) => onChange({ ...value, ru: e.target.value })} />
      <input value={value.en} placeholder={placeholder?.en ?? 'in English'} onChange={(e) => onChange({ ...value, en: e.target.value })} />
    </div>
  );
}

const Rule = ({ value, onChange, rows = 4 }: { value: string; onChange: (v: string) => void; rows?: number }) => (
  <textarea rows={rows} value={value} onChange={(e) => onChange(e.target.value)} />
);

/** Up, down, remove: the order is the order of the lines (their numbers). */
function Moves({ i, n, move, remove }: { i: number; n: number; move: (from: number, to: number) => void; remove?: () => void }) {
  return (
    <span className="moves">
      <button type="button" disabled={i === 0} title={tr('Выше', 'Up')} onClick={() => move(i, i - 1)}>↑</button>
      <button type="button" disabled={i === n - 1} title={tr('Ниже', 'Down')} onClick={() => move(i, i + 1)}>↓</button>
      {remove && <button type="button" title={tr('Удалить', 'Remove')} onClick={remove}>✕</button>}
    </span>
  );
}

const moved = <T,>(list: T[], from: number, to: number): T[] => {
  const l = [...list];
  l.splice(to, 0, ...l.splice(from, 1));
  return l;
};

/** The parts every question has: its id (a new one only), name, wording and rule. */
function QuestionFields<Q extends Question>({ q, onChange, isNew }: { q: Q; onChange: (q: Q) => void; isNew: boolean }) {
  return (
    <>
      {isNew && (
        <Field
          label={tr('Номер', 'Id')}
          help={tr(
            'Под ним ответ хранится в анализах. Латинские буквы, цифры и _. После сохранения не меняется: старые анализы читают ответ по нему.',
            'The answer is kept under it in the analyses. Latin letters, digits and _. Fixed once saved: older analyses read their answer by it.',
          )}
        >
          <input value={q.id} onChange={(e) => onChange({ ...q, id: e.target.value.trim() })} className={ID_PATTERN.test(q.id) ? '' : 'bad'} />
        </Field>
      )}
      <Field label={tr('Короткое название (строка в панели)', 'Short name (the line in the panel)')} help={tr('По-русски и по-английски: показывается на языке интерфейса.', 'In Russian and in English: shown in the interface language.')}>
        <TextPair value={q.short} onChange={(short) => onChange({ ...q, short })} />
      </Field>
      <Field label={tr('Полная формулировка (подсказка строки и отчёт)', 'Full wording (the line’s tooltip and the report)')}>
        <TextPair value={q.question} onChange={(question) => onChange({ ...q, question })} />
      </Field>
      <Field
        label={tr('Правило для модели (по-английски)', 'Rule for the model (in English)')}
        help={tr(
          'Как модель отвечает на вопрос: что считать «да», что «нет», что цитировать. Это часть промпта. Хорошее правило называет пограничные случаи.',
          'How the model answers the question: what counts as yes, what as no, what to quote. It is part of the prompt. A good rule names the borderline cases.',
        )}
      >
        <Rule value={q.rule} onChange={(rule) => onChange({ ...q, rule })} />
      </Field>
    </>
  );
}

const Flag = ({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode }) => (
  <label className="check">
    <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
    {children}
  </label>
);

/** A filter's own properties (docs/config.md "special cases as properties"). */
function FilterFlags({ f, onChange }: { f: Filter; onChange: (f: Filter) => void }) {
  const without = <K extends keyof Filter>(k: K): Filter => {
    const { [k]: _, ...rest } = f;
    return rest as Filter;
  };
  return (
    <Field
      label={tr('Что значит «нет»', 'What “no” means')}
      help={tr(
        '«Не пройден» отмечает вакансию как неподходящую. «Совсем не моя» (один фильтр) показывает красную плашку и не предлагает резюме. Оранжевый — ответ строгий, но подаваться можно. Зарплата: строка видна только когда вакансия называет сумму, минимум пишется в профиле. Предупреждение — скрытый вопрос: его «да» ставит пометку на строке и открывает красные флаги.',
        '“Fails” marks the vacancy as not fitting. “Not mine at all” (one filter) shows the red banner and offers no resume. Orange: the answer stays strict but one may apply anyway. Pay: the line shows only when the vacancy states an amount; the minimum is written in the profile. A warning is a hidden question: its yes puts a mark on the line and opens the red flags.',
      )}
    >
      <div className="flags">
        <Flag checked={!!f.fails} onChange={(v) => onChange(v ? { ...f, fails: true } : without('fails'))}>{tr('не пройден', 'fails')}</Flag>
        <Flag checked={!!f.notMine} onChange={(v) => onChange(v ? { ...f, notMine: true } : without('notMine'))}>{tr('совсем не моя', 'not mine at all')}</Flag>
        <Flag checked={!!f.pay} onChange={(v) => onChange(v ? { ...f, pay: true } : without('pay'))}>{tr('это зарплата', 'this is the pay')}</Flag>
        <Flag checked={!!f.orange} onChange={(v) => onChange(v ? { ...f, orange: { ru: '', en: '' } } : without('orange'))}>{tr('оранжевый', 'orange')}</Flag>
        <Flag checked={!!f.warning} onChange={(v) => onChange(v ? { ...f, warning: { id: `${f.id}_warn`, mark: { ru: '', en: '' }, rule: '' } } : without('warning'))}>
          {tr('с предупреждением', 'with a warning')}
        </Flag>
      </div>
      {f.orange && (
        <Field label={tr('Подсказка оранжевого «нет»', 'Tooltip of the orange “no”')}>
          <TextPair value={f.orange} onChange={(orange) => onChange({ ...f, orange })} />
        </Field>
      )}
      {f.warning && (
        <>
          <Field label={tr('Пометка предупреждения на строке', 'The warning’s mark on the line')}>
            <TextPair value={f.warning.mark} onChange={(mark) => onChange({ ...f, warning: { ...f.warning!, mark } })} placeholder={{ ru: 'нужен PT', en: 'PT required' }} />
          </Field>
          <Field label={tr('Правило предупреждения (по-английски)', 'The warning’s rule (in English)')}>
            <Rule rows={3} value={f.warning.rule} onChange={(rule) => onChange({ ...f, warning: { ...f.warning!, rule } })} />
          </Field>
        </>
      )}
    </Field>
  );
}

/** One question in its card: collapsed to its line, opened to edit. */
function Card({ title, moves, children }: { title: ReactNode; moves?: ReactNode; children: ReactNode }) {
  return (
    <details className="qcard">
      <summary>
        <span className="q">{title}</span>
        {moves}
      </summary>
      {children}
    </details>
  );
}

/** Ids saved before this editing: they are fixed (older analyses read their answers by them). */
function useSavedIds(c: UserConfig) {
  const [ids] = useState(() => new Set([...c.filters, ...c.strengths].map((q) => q.id)));
  return ids;
}

const blank = (id: string): Question => ({ id, short: { ru: '', en: '' }, question: { ru: '', en: '' }, rule: '' });

/** Profile and filters: the profile, the fit rules, the filters, the strengths, the red flags, the unique fit, the score. */
export function ProfileEditor({ c, set }: { c: UserConfig; set: SetConfig }) {
  const saved = useSavedIds(c);
  const list = <K extends 'filters' | 'strengths'>(k: K) => ({
    change: (i: number, q: UserConfig[K][number]) => set({ ...c, [k]: c[k].map((x, j) => (j === i ? q : x)) }),
    move: (from: number, to: number) => set({ ...c, [k]: moved(c[k] as Question[], from, to) }),
    remove: (i: number) => set({ ...c, [k]: c[k].filter((_, j) => j !== i) }),
  });
  const filters = list('filters');
  const strengths = list('strengths');
  const title = (q: Question) => `${q.id} · ${q.short.ru || q.short.en || tr('(без названия)', '(no name)')}`;
  return (
    <>
      <Field
        label={tr('Профиль кандидата', 'The candidate’s profile')}
        help={tr(
          'Кто вы: опыт, сильные стороны, город, языки, минимальная зарплата, что не подходит. Модель сравнивает вакансию с ним. Пишите как для рекрутера; язык любой.',
          'Who you are: experience, strengths, city, languages, the minimum pay, what does not fit. The model compares the vacancy with it. Write it as for a recruiter; any language.',
        )}
      >
        <Rule rows={12} value={c.profile} onChange={(profile) => set({ ...c, profile })} />
      </Field>
      <Field
        label={tr('Какие роли «мои»', 'Which roles are “mine”')}
        help={tr('Правила для первого фильтра («совсем не моя»): какие должности подходят, какие нет, пограничные случаи.', 'Rules for the first filter (“not mine at all”): which roles fit, which do not, the borderline cases.')}
      >
        <Rule rows={8} value={c.fit} onChange={(fit) => set({ ...c, fit })} />
      </Field>

      <h3>{tr('Фильтры', 'Filters')}</h3>
      <p className="hint">{tr('Вопросы «подходит или нет». Порядок — номера строк в панели и отчёте.', 'The “fits or not” questions. Their order gives the line numbers in the panel and the report.')}</p>
      {c.filters.map((f, i) => (
        <Card key={i} title={title(f)} moves={<Moves i={i} n={c.filters.length} move={filters.move} remove={() => filters.remove(i)} />}>
          <QuestionFields q={f} isNew={!saved.has(f.id)} onChange={(q) => filters.change(i, q)} />
          <FilterFlags f={f} onChange={(q) => filters.change(i, q)} />
        </Card>
      ))}
      <button type="button" onClick={() => set({ ...c, filters: [...c.filters, { ...blank(freeId(c, 'f')), fails: true }] })}>
        + {tr('Фильтр', 'Filter')}
      </button>

      <h3>{tr('Сильные стороны', 'Strengths')}</h3>
      <p className="hint">{tr('Вопросы «чем вакансия мне особенно подходит»: их «да» поднимает оценку и попадает в дашборд.', 'The “what makes it a strong fit” questions: their yes raises the score and shows on the dashboard.')}</p>
      {c.strengths.map((s, i) => (
        <Card key={i} title={title(s)} moves={<Moves i={i} n={c.strengths.length} move={strengths.move} remove={() => strengths.remove(i)} />}>
          <QuestionFields q={s} isNew={!saved.has(s.id)} onChange={(q) => strengths.change(i, q)} />
        </Card>
      ))}
      <button type="button" onClick={() => set({ ...c, strengths: [...c.strengths, blank(freeId(c, 's'))] })}>+ {tr('Сильная сторона', 'Strength')}</button>

      <h3>{tr('Красные флаги и особое совпадение', 'Red flags and unique fit')}</h3>
      <Card title={title(c.redFlags)}>
        <QuestionFields q={c.redFlags} isNew={false} onChange={(redFlags) => set({ ...c, redFlags })} />
      </Card>
      <Card title={title(c.uniqueFit)}>
        <QuestionFields q={c.uniqueFit} isNew={false} onChange={(uniqueFit) => set({ ...c, uniqueFit })} />
      </Card>
      <Field
        label={tr('Правила общей оценки (по-английски)', 'Rules of the overall score (in English)')}
        help={tr('Как модель считает оценку 0–100 в кольце рядом с названием вакансии.', 'How the model reaches the 0–100 score in the ring beside the vacancy’s title.')}
      >
        <Rule rows={6} value={c.score} onChange={(score) => set({ ...c, score })} />
      </Field>
    </>
  );
}

/** Resumes: the master templates and the question that picks one. */
export function ResumesEditor({ c, set }: { c: UserConfig; set: SetConfig }) {
  const change = (i: number, t: ResumeTemplate) => set({ ...c, templates: c.templates.map((x, j) => (j === i ? t : x)) });
  // Saved ones keep their id: the applications made from them name it.
  const [saved] = useState(() => new Set(c.templates.map((t) => t.id)));
  return (
    <>
      <p className="hint">
        {tr(
          'Шаблон — мастер-резюме в своей папке внутри папки мастер-резюме (один .docx в папке). По ответу анализа создаётся копия под вакансию; мастер не меняется никогда.',
          'A template is a master resume in its own folder inside the master resume folder (one .docx a folder). From the analysis’s answer a copy is made for the vacancy; the master is never changed.',
        )}
      </p>
      {c.templates.map((t, i) => (
        <div className="row template" key={i}>
          <input title={tr('Номер', 'Id')} value={t.id} readOnly={saved.has(t.id) && c.templates.filter((x) => x.id === t.id).length === 1} onChange={(e) => change(i, { ...t, id: e.target.value.trim() })} />
          <input title={tr('Название в панели', 'Label in the panel')} placeholder="PM" value={t.label} onChange={(e) => change(i, { ...t, label: e.target.value })} />
          <input title={tr('Папка в masterCV', 'Folder in masterCV')} placeholder="PM" value={t.folder} onChange={(e) => change(i, { ...t, folder: e.target.value })} />
          <Moves
            i={i}
            n={c.templates.length}
            move={(from, to) => set({ ...c, templates: moved(c.templates, from, to) })}
            remove={c.templates.length > 1 ? () => set({ ...c, templates: c.templates.filter((_, j) => j !== i) }) : undefined}
          />
        </div>
      ))}
      <div className="hint">{tr('Номер · название · папка. Порядок важен: при двух шаблонах «да» на вопрос ниже — первый.', 'Id · label · folder. The order matters: with two templates, yes to the question below is the first.')}</div>
      <button
        type="button"
        onClick={() => {
          const ids = new Set(c.templates.map((t) => t.id));
          let n = c.templates.length + 1;
          while (ids.has(`t${n}`)) n++;
          set({ ...c, templates: [...c.templates, { id: `t${n}`, label: '', folder: '' }] });
        }}
      >
        + {tr('Шаблон', 'Template')}
      </button>
      {c.templates.length > 1 ? (
        <>
          <h3>{tr('Вопрос о выборе резюме', 'The question that picks the resume')}</h3>
          <p className="hint">
            {c.templates.length === 2
              ? tr('Два шаблона: «да» — первый, «нет» — второй.', 'Two templates: yes is the first, no the second.')
              : tr('Больше двух: модель отвечает номером шаблона.', 'More than two: the model answers with the template’s id.')}
          </p>
          <QuestionFields q={c.templateQuestion} isNew={false} onChange={(templateQuestion) => set({ ...c, templateQuestion })} />
        </>
      ) : (
        <p className="hint">{tr('Один шаблон: модель не спрашивается, строка резюме всегда ведёт к нему.', 'One template: the model is not asked, the resume’s line always leads to it.')}</p>
      )}
    </>
  );
}

/** Mail: the Gmail label and the time zone of letters. */
export function MailEditor({ c, set }: { c: UserConfig; set: SetConfig }) {
  return (
    <>
      <Field
        label={tr('Ярлык Gmail для писем о работе', 'Gmail label for letters about work')}
        help={tr(
          'Проверка почты ставит его на письма о ваших откликах (создаёт, если нет). Каждое изменение в Gmail записывается в журнал. Новое имя — новый ярлык; старый остаётся в Gmail.',
          'The mail check puts it on letters about your applications (and makes it when there is none). Every change in Gmail goes into the journal. A new name is a new label; the old one stays in Gmail.',
        )}
      >
        <input value={c.gmailLabel} onChange={(e) => set({ ...c, gmailLabel: e.target.value })} />
      </Field>
      <Field
        label={tr('Часовой пояс', 'Time zone')}
        help={tr('Пояс IANA (Europe/Lisbon): время встречи в письме без пояса считается в нём.', 'An IANA zone (Europe/Lisbon): a meeting time in a letter that names no zone is read in it.')}
      >
        <input value={c.timezone} onChange={(e) => set({ ...c, timezone: e.target.value.trim() })} />
      </Field>
    </>
  );
}
