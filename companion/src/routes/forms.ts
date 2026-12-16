/** Recorded application forms. */
import fs from 'node:fs';
import type { Hono } from 'hono';
import { type ModelFormReply, formSchema } from '../../../shared/form-prep.ts';
import { type LlmSettings, runStructured } from '../llm.ts';
import { messageOf } from '../../../shared/problems.ts';
import { tr } from '../../../shared/i18n.ts';
import { isSavedForm } from '../../../shared/forms.ts';
import { saveForm } from '../forms.ts';
import { type Folders, rootDirOf, sessionsDirOf, noSessions, sessionIdOf, folderOfForms, formPlaced } from './common.ts';

export function formsRoutes(app: Hono) {
  /** A form the user is filling in: sent again with every change, the whole record each time (of its markup only what is new). */
  app.post('/forms', async (c) => {
    const { form, settings } = await c.req.json<{ form: unknown; settings: Folders }>();
    if (!isSavedForm(form)) return c.json({ error: tr('Форма записана не полностью.', 'The form was not recorded whole.') }, 400);
    const sessionsDir = sessionsDirOf(settings);
    if (!fs.existsSync(sessionsDir)) return noSessions(c); // the same disk
    saveForm(rootDirOf(settings), form, sessionIdOf(sessionsDir, form.owner?.id), folderOfForms(settings), formPlaced(settings));
    return c.json({ ok: true });
  });

  /** The answers of a form prepared ahead, when the extension cannot ask the model itself (claude -p, or the API refused the browser). */
  app.post('/forms/answer', async (c) => {
    const b = await c.req.json<{ settings: LlmSettings; system: string; user: string }>();
    try {
      const r = await runStructured<ModelFormReply>(b.settings, b.system, b.user, formSchema(), { effort: 'low' });
      return c.json({ ...r.result, costUsd: r.costUsd });
    } catch (e) {
      return c.json({ error: messageOf(e) }, 500);
    }
  });
}
