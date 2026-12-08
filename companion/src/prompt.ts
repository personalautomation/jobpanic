import fs from 'node:fs';
import { MASTER_FOLDERS, type CvTemplate } from '../../shared/analysis.ts';
import { RESUMES_FILE, RULE_FILES, type Rules } from '../../shared/prompt.ts';
import { ruleFile } from './config.ts';
import { readCvLines } from './cv-diff.ts';
import { findMasterCv } from './cv.ts';

let resumes: { key: string; text: string } | undefined;

/**
 * The master resumes' text, one <resume> per template, for the overall score; read from Word again only when a file
 * changed. A missing one is left out (no masterCV folder: none at all).
 */
export async function readResumes(masterCvDir: string): Promise<string> {
  const files = (Object.keys(MASTER_FOLDERS) as CvTemplate[]).flatMap((t) => {
    try {
      const file = findMasterCv(masterCvDir, t);
      return [{ t, file, key: `${file}:${fs.statSync(file).mtimeMs}` }];
    } catch {
      return [];
    }
  });
  const key = files.map((f) => f.key).join('|');
  if (resumes?.key !== key) {
    const texts = await Promise.all(files.map(async ({ t, file }) => `<resume template="${MASTER_FOLDERS[t]}">\n${(await readCvLines(file)).map((l) => l.text).join('\n')}\n</resume>`));
    resumes = { key, text: texts.join('\n') };
  }
  return resumes.text;
}

/** Rules are read from disk on every request, so editing rules/*.md needs no rebuild or restart. The resumes too, when the folder is given. */
export async function readRules(masterCvDir?: string): Promise<Rules> {
  const rules = Object.fromEntries(RULE_FILES.map((f) => [f, fs.readFileSync(ruleFile(f), 'utf8')])) as Rules;
  const text = masterCvDir ? await readResumes(masterCvDir) : '';
  return text ? { ...rules, [RESUMES_FILE]: text } : rules;
}
