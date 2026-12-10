/**
 * The review of the user's comments on the score (the user's decision, 2026-12-10): the extension sends the comments it
 * kept, they go into a folder of their own beside the sessions (`feedback/<date_time>/`), and Claude opens there (launch.ts writes its CLAUDE.md) with
 * instructions to correct the score's rules and other prompts. Nothing is kept here before that: the browser keeps them.
 */
import fs from 'node:fs';
import path from 'node:path';
import type { ScoreFeedback } from '../../shared/score-feedback.ts';
import { tr } from '../../shared/i18n.ts';
import { RULES_DIR, toWindowsPath } from './config.ts';
import { isSessionId } from './sessions.ts';

const isFeedback = (f: unknown): f is ScoreFeedback =>
  !!f && typeof f === 'object' && typeof (f as ScoreFeedback).value === 'number' &&
  ['id', 'title', 'quote', 'comment', 'at'].every((k) => typeof (f as Record<string, unknown>)[k] === 'string');

/** `sessionOf`: the session id of an analysis (a clientId is resolved), undefined when it is not saved (or deleted). */
export function writeReview(sessionsDir: string, items: unknown[], sessionOf: (id: string) => string | undefined, now = new Date()): string {
  const list = items.filter(isFeedback);
  if (!list.length) throw new Error(tr('Нет комментариев для разбора.', 'No comments to review.'));
  const p = (n: number) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}_${p(now.getHours())}${p(now.getMinutes())}${p(now.getSeconds())}`;
  const dir = path.join(path.dirname(sessionsDir), 'feedback', stamp);
  fs.mkdirSync(dir, { recursive: true });
  const rows = list.map((f) => {
    const id = sessionOf(f.id);
    const folder = id && isSessionId(id) && fs.existsSync(path.join(sessionsDir, id, 'meta.json')) ? path.join(sessionsDir, id) : undefined;
    return { id: f.id, title: f.title, company: f.company, value: f.value, quote: f.quote, comment: f.comment, at: f.at, session: folder && toWindowsPath(folder) };
  });
  fs.writeFileSync(path.join(dir, 'feedback.json'), JSON.stringify(rows, null, 2));
  fs.writeFileSync(
    path.join(dir, 'feedback.md'),
    '# Несогласия пользователя со скорингом\n' +
      rows
        .map(
          (f, i) =>
            `\n## ${i + 1}. ${f.title}${f.company ? ` — ${f.company}` : ''} (скоринг ${f.value})\n\n` +
            `- Когда: ${f.at}\n- Сессия анализа: ${f.session ?? `не найдена (id ${f.id}): удалена или ещё не сохранена`}\n\n` +
            `Выделенный текст:\n\n> ${f.quote.replace(/\n/g, '\n> ')}\n\nКомментарий:\n\n${f.comment}\n`,
        )
        .join(''),
  );
  return dir;
}

export function reviewInstructions(dir: string): string {
  return `# Разбор несогласий со скорингом

Пользователь в расширении JobPanic выделял текст в карточке скоринга вакансии (общая оценка 0–100: пункты «что подняло и
что опустило» и расшифровка расчёта) и оставлял комментарий, с чем не согласен. Здесь все такие комментарии с прошлого
разбора. Задача: поправить правила скоринга и другие промпты так, чтобы модель считала, как считает пользователь.

Файлы:
- feedback.md — комментарии: вакансия, скоринг, выделенный текст, комментарий, путь к папке сессии анализа.
- feedback.json — то же для кода.
- В папке каждой сессии: result.json (ответ модели; скоринг в score: value, points, calculation), vacancy.md (текст
  вакансии), prompt-system.md и prompt-user.md (промпт ровно как ушёл модели), rules-snapshot/ (правила на момент анализа),
  feedback.md (прошлые разборы этой сессии, если есть).
- Действующие правила (их и правим): ${toWindowsPath(RULES_DIR)} (из Ubuntu: ${RULES_DIR}). Если рядом с файлом есть его
  копия X.local.md (или .json), действует и правится она. Скоринг описан в questions.md, раздел «Overall score».

В начале разговора: прочитай feedback.md, затем по каждому комментарию result.json и vacancy.md его сессии (каждый файл
отдельно инструментом Read; если вывод обрезан, дочитай), затем действующий questions.md. Сгруппируй комментарии по
причине и для каждой группы кратко скажи: что модель посчитала, что хочет пользователь, какое правило это даёт.
Предложи конкретные правки действующих правил (скоринга и других, если комментарий о них) и вноси их только после
согласия пользователя. Не подгоняй правило под одну вакансию: формулируй общее правило.

После правок запиши в review.md в этой папке: какие комментарии разобраны, что было не так, какое правило изменено и как.
В feedback.md папки каждой затронутой сессии допиши короткую запись о том же (по этим записям промпты улучшаются дальше).
Проверить правку можно, проанализировав вакансию заново (↻ «Проанализировать заново» в панели; это платный вызов):
предложи пользователю, какие вакансии стоит перепроверить.

Путь к папке для Проводника: ${toWindowsPath(dir)}
`;
}
