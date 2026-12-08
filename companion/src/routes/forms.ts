/** Recorded application forms. */
import fs from 'node:fs';
import type { Hono } from 'hono';
import { tr } from '../../../shared/i18n.ts';
import { type ApplicationRef, listApplications } from '../applications.ts';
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
    const rootDir = rootDirOf(settings);
    let apps: ApplicationRef[] | undefined;
    const folderOf = (id: string) => folderOfForms(settings, (apps ??= listApplications(rootDir)))(id);
    saveForm(rootDir, form, sessionIdOf(sessionsDir, form.owner?.id), folderOf, () => (apps ??= listApplications(rootDir)).map((a) => a.folder), formPlaced(settings));
    return c.json({ ok: true });
  });
}
