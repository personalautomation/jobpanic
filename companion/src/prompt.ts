import fs from 'node:fs';
import path from 'node:path';
import { errorText } from '../../shared/problems.ts';
import { addressesIn } from '../../shared/mail-address.ts';
import { type CvTemplate, masterFolder } from '../../shared/analysis.ts';
import { config } from '../../shared/config.ts';
import { RESUMES_FILE, RULE_FILES, type Rules } from '../../shared/prompt.ts';
import { ruleFile } from './config.ts';
import { readCvLines } from './cv-diff.ts';
import { findMasterCv } from './cv.ts';

let resumes: { key: string; text: string } | undefined;
const leftOut = (t: CvTemplate, e: unknown) => console.warn(`resume ${masterFolder(t)} left out of the prompt: ${errorText(e)}`);

/**
 * The master resumes' text, one <resume> per template, for the overall score; read from Word again only when a file
 * changed. One that cannot be found or read (two .docx in a folder, a broken file) is left out, with a line in the journal:
 * the analysis goes on without it.
 */
export async function readResumes(masterCvDir: string): Promise<string> {
  const files = config().templates.flatMap(({ id: t, folder }) => {
    try {
      const file = findMasterCv(masterCvDir, t);
      return [{ t, folder, file, key: `${file}:${fs.statSync(file).mtimeMs}` }];
    } catch (e) {
      // A template not used at all (no folder) says nothing.
      if (fs.existsSync(path.join(masterCvDir, folder))) leftOut(t, e);
      return [];
    }
  });
  const key = files.map((f) => f.key).join('|');
  if (resumes?.key !== key) {
    const texts = await Promise.all(
      files.map(({ t, folder, file }) =>
        readCvLines(file).then(
          (lines) => `<resume template="${folder}">\n${lines.map((l) => l.text).join('\n')}\n</resume>`,
          (e) => (leftOut(t, e), ''),
        ),
      ),
    );
    resumes = { key, text: texts.filter(Boolean).join('\n') };
  }
  return resumes.text;
}

/** The user's own addresses (as keys) in the master resumes: letters come to them, they are never a vacancy's (docs/mail.md). */
export const resumeAddresses = async (masterCvDir: string): Promise<string[]> => addressesIn(await readResumes(masterCvDir));

/** Rules are read from disk on every request, so editing rules/*.md needs no rebuild or restart; the resumes with them. */
export async function readRules(masterCvDir: string): Promise<Rules> {
  const rules = Object.fromEntries(RULE_FILES.map((f) => [f, fs.readFileSync(ruleFile(f), 'utf8')])) as Rules;
  const text = await readResumes(masterCvDir);
  return text ? { ...rules, [RESUMES_FILE]: text } : rules;
}
