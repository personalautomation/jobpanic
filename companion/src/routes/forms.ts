/** Recorded application forms. */
import fs from 'node:fs';
import path from 'node:path';
import type { Hono } from 'hono';
import { type ModelFormReply, formSchema } from '../../../shared/form-prep.ts';
import { type LlmSettings, runStructured } from '../llm.ts';
import { findSession } from '../vacancy-match.ts';
import { messageOf } from '../../../shared/problems.ts';
import { tr } from '../../../shared/i18n.ts';
import { type ApplicationRef, listApplications } from '../applications.ts';
import { isSavedForm } from '../../../shared/forms.ts';
import { saveForm } from '../forms.ts';
import { type Folders, rootDirOf, sessionsDirOf, noSessions, sessionIdOf, folderOfForms, formPlaced, bodyOf } from './common.ts';

/** The form prepared ahead for an analysis (shared/form-prep.ts): in its session. */
const FORM_PREP_FILE = 'form-prep.json';

export function formsRoutes(app: Hono) {
  /** A form the user is filling in: sent again with every change, the whole record each time (of its markup only what is new). */
  app.post('/forms', async (c) => {
    const { form, settings } = await c.req.json<{ form: unknown; settings: Folders }>();
    if (!isSavedForm(form)) return c.json({ error: tr('Форма записана не полностью.', 'The form was not recorded whole.') }, 400);
    const sessionsDir = sessionsDirOf(settings);
    if (!fs.existsSync(sessionsDir)) return noSessions(c); // the same disk
    const rootDir = rootDirOf(settings);
    let apps: ApplicationRef[] | undefined;
    const folderOf = (id: string) => folderOfForms(settings, (apps ??= listApplications(rootDir)))(id);
    saveForm(rootDir, form, sessionIdOf(sessionsDir, form.owner?.id), folderOf, () => (apps ??= listApplications(rootDir)).map((a) => a.folder), formPlaced(settings));
    return c.json({ ok: true });
  });

  /**
   * The form prepared ahead by the extension's background (lib/form-prep.ts), kept in the analysis's session: the
   * questions found, the answers and how sure each is. Sent again when prepared again.
   */
  app.post('/sessions/:id/form-prep', async (c) => {
    const b = await bodyOf<Folders & { prep?: { status?: unknown } }>(c);
    const sessionsDir = sessionsDirOf(b);
    if (!fs.existsSync(sessionsDir)) return noSessions(c); // never "deleted"
    try {
      const dir = findSession(sessionsDir, c.req.param('id')!);
      if (!dir || typeof b.prep?.status !== 'string') return c.json({ saved: false }); // deleted: nothing to keep it in
      fs.writeFileSync(path.join(dir, FORM_PREP_FILE), JSON.stringify(b.prep, null, 2));
      return c.json({ saved: true });
    } catch (e) {
      return c.json({ error: messageOf(e) }, 400);
    }
  });

  /** The answers of a form prepared ahead, when the extension cannot ask the model itself (claude -p, or the API refused the browser). */
  app.post('/forms/answer', async (c) => {
    const b = await c.req.json<{ settings: LlmSettings; system: string; user: string }>();
    try {
      const r = await runStructured<ModelFormReply>(b.settings, b.system, b.user, formSchema(), { effort: 'low' });
      return c.json({ answers: r.result.answers, resumeField: r.result.resume_field, costUsd: r.costUsd });
    } catch (e) {
      return c.json({ error: messageOf(e) }, 500);
    }
  });
}
