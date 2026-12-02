import fs from 'node:fs';
import path from 'node:path';
import { RULE_FILES, type Rules } from '../../shared/prompt.ts';
import { ruleFile } from './config.ts';

/** Rules are read from disk on every request, so editing rules/*.md needs no rebuild or restart. */
export function readRules(): Rules {
  return Object.fromEntries(RULE_FILES.map((f) => [f, fs.readFileSync(ruleFile(f), 'utf8')])) as Rules;
}
