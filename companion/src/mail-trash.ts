import { config } from '../../shared/config.ts';
import { DEFAULT_CONFIG } from '../../shared/default-config.ts';
import fs from 'node:fs';
import path from 'node:path';
import { tr } from '../../shared/i18n.ts';
import { type AuditEntry, type MailBrief, type MailRef, inTelegram, trashWanted } from '../../shared/mail.ts';
import { writerOf } from '../../shared/mail-address.ts';
import { sumCosts } from '../../shared/price.ts';
import { type ApplicationRef, scanApplications, updateApplication } from './applications.ts';
import { unaskedLines } from './gmail.ts';
import { type Letter, type MailDeps, audit, briefly, changeState, idOf, readState, unknownLetter, vacancyOf } from './mail-state.ts';
import { writeLetter } from './mail-save.ts';
import { byHirifyMail } from './mail-read.ts';
import { messageOf } from '../../shared/problems.ts';

/** Hirify's refusal of an application that is no vacancy here (the letters the model calls refusals): saved in <root>/mail/hirify, then to the trash. */
export function trashLoose(rootDir: string, letters: Letter[]): void {
  // One saved before was dealt with: taken back from the trash, it stays there.
  const dir = path.join(rootDir, 'mail', 'hirify');
  const saved = fs.existsSync(dir) ? fs.readdirSync(dir) : [];
  const mine = letters.filter((l) => !l.sent && byHirifyMail(l.from) && !saved.some((f) => f.endsWith(`_${l.id}.md`)));
  const refs = mine.map((l) => writeLetter(path.join(rootDir, 'mail'), { ...l, kind: 'rejected', sure: true }, true, 'hirify'));
  changeState(rootDir, (s) => void (s.trashLoose = [...(s.trashLoose ?? []).filter((m) => !refs.some((r) => r.id === m.id)), ...refs]));
}

export interface Trashed {
  changed: ApplicationRef[];
  moved: number;
  letters: MailBrief[];
  problems: string[];
  costUsd: number | null;
}

/** Moves the saved receipts and refusals to the trash in Gmail, also those that could not be moved before. Never throws: they are saved. */
export const trashReceipts = (rootDir: string, d: MailDeps): Promise<Trashed> =>
  moveReceipts(rootDir, d).catch((e) => ({ changed: [], moved: 0, letters: [], costUsd: null, problems: [messageOf(e)] }));

async function moveReceipts(rootDir: string, d: MailDeps): Promise<Trashed> {
  const { apps } = scanApplications(rootDir);
  // Never one whose text is not here.
  const wanted: { ref?: ApplicationRef; id: string; brief: MailBrief }[] = apps.flatMap((ref) => (ref.app.mail ?? []).filter((m) => trashWanted(m) && fs.existsSync(path.join(ref.folder, m.file))).map((m) => ({ ref, id: m.id, brief: briefly(m) })));
  // Of no vacancy: Hirify's refusals (trashLoose), their texts in <root>/mail.
  for (const m of readState(rootDir).trashLoose ?? []) if (fs.existsSync(path.join(rootDir, 'mail', m.file))) wanted.push({ id: m.id, brief: briefly(m) });
  if (!wanted.length) return { changed: [], moved: 0, letters: [], problems: [], costUsd: 0 };
  const letters: MailBrief[] = [];
  const trashRun = await d.gmail('trash_message', wanted.map(({ id }) => ({ messageId: id })));
  const { results, costUsd } = trashRun;
  const changed = new Set<ApplicationRef>();
  let failed = '';
  let moved = 0;
  const at = d.now().toISOString();
  audit(rootDir, [...results.map((r, i): AuditEntry => ({ at, action: 'trash', ok: !('error' in r), ...('error' in r && { error: r.error }), letter: wanted[i]!.brief, ...(wanted[i]!.ref && { vacancy: vacancyOf(wanted[i]!.ref!) }) })), ...unaskedLines(trashRun, 'trash', at)]);
  results.forEach((r, i) => {
    const { ref, id, brief } = wanted[i]!;
    if ('error' in r) return void (failed = r.error);
    letters.push(brief);
    if (!ref) return void (moved++, changeState(rootDir, (s) => void (s.trashLoose = s.trashLoose?.filter((m) => m.id !== id))));
    ref.app = updateApplication(ref.folder, (a) => a.mail?.filter((m) => m.id === id).forEach((m) => (m.trash = at)));
    changed.add(ref);
    moved++;
  });
  return { changed: [...changed], moved, letters, costUsd, problems: failed ? [`${tr('Письма сохранены, но не все убраны в корзину Gmail', 'The letters are saved, but not all were moved to the trash in Gmail')}: ${failed}`] : [] };
}

/** The label of the letters about work, of the configuration (gmailLabel); the user's own, maybe there before (its sub-labels are theirs). */
export const workLabel = () => config().gmailLabel;

export const writerIsMe = (m: MailRef) => writerOf(m) === 'me';

type Labeled = { labeled: MailBrief[]; problems: string[]; costUsd: number | null };

/** Gives the letters about work workLabel() in Gmail (made when there is none), also those that failed before. Never throws. */
export const labelWork = (rootDir: string, d: MailDeps): Promise<Labeled> =>
  putLabel(rootDir, d).catch((e) => ({ labeled: [], costUsd: null, problems: [`${tr('Ярлык Gmail не поставлен', 'The Gmail label was not set')}: ${messageOf(e)}`] }));

async function putLabel(rootDir: string, d: MailDeps): Promise<Labeled> {
  // Where Gmail is called: a message of Telegram is never labelled there, whoever put it in the list.
  const state = readState(rootDir);
  const wanted = (state.toLabel ?? []).filter((x) => !inTelegram(idOf(x)));
  if (!wanted.length) return { labeled: [], problems: [], costUsd: 0 };
  const costs: (number | null)[] = [];
  // The id found is of the name then in effect: another name, another label (an older state names none: the first one's).
  const name = workLabel();
  let label = (state.workLabelName ?? DEFAULT_CONFIG.gmailLabel) === name ? state.workLabel : undefined;
  if (!label) {
    const list = await d.gmail('list_labels', [{}]);
    costs.push(list.costUsd);
    const r = list.results[0]!;
    if ('error' in r) throw new Error(r.error);
    label = (r.data?.labels ?? []).find((l: any) => l?.name === workLabel())?.labelId;
    if (!label) {
      const made = await d.gmail('create_label', [{ displayName: workLabel() }]);
      costs.push(made.costUsd);
      const m = made.results[0]!;
      label = 'data' in m ? (m.data?.labelId ?? m.data?.label?.labelId) : undefined;
      const error = 'error' in m ? m.error : tr('нет id ярлыка', 'no label id');
      const at = d.now().toISOString();
      audit(rootDir, [{ at, action: 'create-label', label: workLabel(), ok: !!label, ...(!label && { error }) }, ...unaskedLines(made, 'create-label', at)]);
      if (!label) throw new Error(error);
    }
    changeState(rootDir, (s) => void Object.assign(s, { workLabel: label, workLabelName: name }));
  }
  const run = await d.gmail('label_message', wanted.map((x) => ({ messageId: idOf(x), labelIds: [label!] })));
  costs.push(run.costUsd);
  const done = wanted.filter((_, i) => 'data' in run.results[i]!);
  const failed = run.results.find((r): r is { error: string } => 'error' in r);
  // An id from before is shown as the saved letter.
  const apps = scanApplications(rootDir).apps;
  const saved = new Map(apps.flatMap((a) => (a.app.mail ?? []).map((m) => [m.id, { brief: briefly(m), ref: a }] as const)));
  const at = d.now().toISOString();
  audit(rootDir, wanted.map((x, i) => {
    const r = run.results[i]!;
    const known = saved.get(idOf(x));
    const letter = typeof x !== 'string' ? x : (known?.brief ?? unknownLetter(x));
    return { at, action: 'label', label: workLabel(), ok: 'data' in r, ...('error' in r && { error: r.error }), letter, ...(known && { vacancy: vacancyOf(known.ref) }) } as AuditEntry;
  }).concat(unaskedLines(run, 'label', at, (id) => (id === label ? workLabel() : id))));
  changeState(rootDir, (s) => {
    s.toLabel = (s.toLabel ?? []).filter((x) => !done.some((y) => idOf(y) === idOf(x)));
    if (failed && !done.length) delete s.workLabel; // maybe deleted in Gmail: looked up again next time
  });
  const labeled = done.flatMap((x) => (typeof x !== 'string' ? [x] : saved.has(x) ? [saved.get(x)!.brief] : []));
  return { labeled, costUsd: sumCosts(costs), problems: failed ? [`${tr('Не на всех письмах о работе ярлык', 'Not all letters about work have the label')} «${workLabel()}»: ${failed.error}`] : [] };
}
