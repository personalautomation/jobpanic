// The fingerprint of what the model gets besides the vacancy: the system prompt (rules, resumes, the output language) and
// the questions' schema. Saved with every analysis the companion makes (meta.json `prompt`); the Hirify queue prepared
// ahead analyses again what it made with another one than now (the user's decision, 2026-12-09: prompts get tuned).
import { createHash } from 'node:crypto';
import { resultSchema } from '../../shared/analysis.ts';
import { type Rules, buildPromptFrom } from '../../shared/prompt.ts';
import type { Lang } from '../../shared/i18n.ts';

// The schema follows the configuration's questions.
export const promptPrint = (system: string) => createHash('sha256').update(system + JSON.stringify(resultSchema())).digest('hex').slice(0, 16);

const NO_PAGE = { url: '', pageTitle: '', title: '', company: '', header: '', description: '', source: 'page' as const };
/** Of the rules now: the system prompt does not depend on the vacancy. */
export const promptPrintOf = (rules: Rules, lang: Lang) => promptPrint(buildPromptFrom(rules, NO_PAGE, lang).system);
