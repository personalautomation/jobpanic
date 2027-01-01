/**
 * The review of the user's disagreements with the model (the user's decisions, 2026-12-10): the extension sends the ones it
 * kept (the score's card, a question's justification, "What they look for"), they go into a folder of their own beside the
 * sessions (`feedback/<date_time>/`), and Claude opens there (openClaude writes its CLAUDE.md) with instructions to
 * correct the rules. Nothing is kept here before that: the browser keeps them.
 */
import { configFile } from './user-config.ts';
import fs from 'node:fs';
import path from 'node:path';
import type { Feedback } from '../../shared/feedback.ts';
import { tr } from '../../shared/i18n.ts';
import { RULES_DIR, toWindowsPath } from './config.ts';
import { stamp } from '../../shared/stamp.ts';

const isFeedback = (f: unknown): f is Feedback =>
  !!f && typeof f === 'object' &&
  ['id', 'title', 'field', 'label', 'quote', 'comment', 'at'].every((k) => typeof (f as Record<string, unknown>)[k] === 'string');

/** `folderOf`: the session folder of an analysis (its clientId or session id), undefined when it is not saved (or deleted). */
export function writeReview(sessionsDir: string, items: unknown[], folderOf: (id: string) => string | undefined, now = new Date()): string {
  const list = items.filter(isFeedback);
  if (!list.length) throw new Error(tr('Нет комментариев для разбора.', 'No comments to review.'));
  const dir = path.join(path.dirname(sessionsDir), 'feedback', stamp(now));
  fs.mkdirSync(dir, { recursive: true });
  const rows = list.map((f) => {
    const folder = folderOf(f.id);
    const { id, title, company, field, label, value, mine, quote, preset, comment, at } = f;
    return { id, title, company, field, label, value, mine, quote, preset, comment, at, session: folder && toWindowsPath(folder) };
  });
  fs.writeFileSync(path.join(dir, 'feedback.json'), JSON.stringify(rows, null, 2));
  fs.writeFileSync(
    path.join(dir, 'feedback.md'),
    '# Несогласия пользователя с анализом\n' +
      rows
        .map(
          (f, i) =>
            `\n## ${i + 1}. ${f.title}${f.company ? ` — ${f.company}` : ''}\n\n` +
            `- Поле: ${f.label} (${f.field}${typeof f.value === 'number' ? `, скоринг ${f.value}` : ''})\n` +
            `- Когда: ${f.at}\n- Сессия анализа: ${f.session ?? `не найдена (id ${f.id}): удалена или ещё не сохранена`}\n\n` +
            (typeof f.mine === 'number'
              ? `Оценка пользователя: ${f.mine} (модель: ${f.value ?? 'нет'})\n\n`
              : `Выделенный текст:\n\n> ${f.quote.replace(/\n/g, '\n> ')}\n\n`) +
            (f.preset ? `Готовый ответ: ${f.preset}\n\n` : '') +
            (f.comment ? `Комментарий:\n\n${f.comment}\n` : ''),
        )
        .join(''),
  );
  return dir;
}

export function reviewInstructions(dir: string): string {
  return `# Разбор несогласий с анализом

Пользователь в расширении JobPanic выделял текст в анализе вакансии и отмечал, с чем не согласен: в карточке скоринга
(общая оценка 0–100: пункты «что подняло и что опустило» и расшифровка расчёта, поле score), в обосновании ответа на
вопрос (q1–q10, qs) или в «Что они ищут» (looking_for). К каждому — один из трёх готовых ответов поля (обычно в какую
сторону модель ошиблась: «этот фактор не влияет», «влияет в другую сторону»…) и/или комментарий. Ещё он
ставит вакансии свой скоринг с шагом 10 (в feedback.md «Оценка пользователя», в feedback.json поле mine рядом с value
модели), комментарий к нему необязателен. Здесь всё это с прошлого
разбора. Задача: поправить правила так, чтобы модель отвечала и считала, как считает пользователь.

Файлы:
- feedback.md — несогласия: вакансия, поле, выделенный текст, готовый ответ, комментарий, путь к папке сессии анализа.
- feedback.json — то же для кода.
- В папке каждой сессии: result.json (ответ модели; скоринг в score: value, points, calculation; с 2026-12-24 необоснованный «cap 25» из него убирает код, в более старых он остался; с 2026-12-28 код сам ставит забытый моделью потолок проваленного фильтра, 15 или 30, в более старых его нет; ответ модели как был — response.json), prompt-user.md
  (текст вакансии, снятый со страницы, ровно как ушёл модели), prompt-system.md (остальной промпт), rules-snapshot/ (правила на момент анализа),
  feedback.md (прошлые разборы этой сессии, если есть).
- Действующие правила (их и правим): конфигурация пользователя ${toWindowsPath(configFile())} (из Ubuntu: ${configFile()}):
  профиль кандидата (profile), соответствие роли (fit), правило каждого вопроса (поле rule у filters, strengths,
  templateQuestion, redFlags, uniqueFit) и скоринг (score); после правки поставь в ней changedAt на текущее время, иначе браузер
  перезапишет её своей копией. Общая часть — в ${toWindowsPath(RULES_DIR)} (из Ubuntu: ${RULES_DIR}): questions.md (формат
  ответов, места вопросов), ats-text.md; если рядом с файлом есть его копия X.local.md (или .json), действует и правится она.

В начале разговора: прочитай feedback.md, затем по каждому несогласию result.json и prompt-user.md его сессии (каждый файл
отдельно инструментом Read; если вывод обрезан, дочитай), затем действующие правила тех полей, о которых они.
Оценки пользователя разбирай все вместе: разница до 5 — согласие (шаг 10), и такие оценки тоже нужны, правка не должна их
сломать. Ищи общее в расхождениях (модель завышает или занижает всё, или вакансии с одним признаком); где причина не ясна
из комментария, предположи её по result.json и спроси пользователя. Оценки прошлых разборов — в feedback.json соседних
папок: сверяй с ними и новую правку.
Сгруппируй несогласия по причине и для каждой группы кратко скажи: что модель ответила, что хочет пользователь, какое
правило это даёт. Предложи конкретные правки действующих правил и вноси их только после
согласия пользователя. Не подгоняй правило под одну вакансию: формулируй общее правило.

После правок запиши в review.md в этой папке: какие несогласия разобраны, что было не так, какое правило изменено и как.
В feedback.md папки каждой затронутой сессии допиши короткую запись о том же (по этим записям промпты улучшаются дальше).
Проверить правку можно, проанализировав вакансию заново (↻ «Проанализировать заново» в панели; это платный вызов):
предложи пользователю, какие вакансии стоит перепроверить.

Путь к папке для Проводника: ${toWindowsPath(dir)}
`;
}
