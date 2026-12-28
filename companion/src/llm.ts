import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Anthropic from '@anthropic-ai/sdk';
import { type AnalysisResult, type ModelResult, answersFromList, resultSchema } from '../../shared/analysis.ts';
import { callApi } from '../../shared/api.ts';
import { rawCost } from '../../shared/price.ts';
import { timed } from './perf.ts';
import { CLAUDE_BIN } from './config.ts';
import { tr } from '../../shared/i18n.ts';

export interface LlmSettings {
  provider: 'api' | 'subscription';
  apiKey?: string;
  model: string;
  effort: 'low' | 'medium' | 'high' | 'xhigh' | 'max';
}

interface Structured<T> {
  result: T;
  raw: unknown;
  model: string;
  /** USD of the whole call (every pause_turn round); null when the model's price is unknown. */
  costUsd: number | null;
}

interface CallOptions {
  /** Let the model search and read the web (web_search/web_fetch on the API, WebSearch/WebFetch in claude -p). */
  web?: boolean;
  effort?: LlmSettings['effort'];
  timeoutMs?: number;
}

/** One structured call: the answer is JSON matching `schema`. */
export async function runStructured<T>(
  s: LlmSettings,
  system: string,
  user: string,
  schema: object,
  opts: CallOptions = {},
): Promise<Structured<T>> {
  return timed(`${s.provider === 'api' ? 'Claude API' : 'claude -p'} ${s.model} ${opts.effort ?? s.effort}${opts.web ? ' web' : ''}`, () =>
    s.provider === 'api' ? runApi<T>(s, system, user, schema, opts) : runSubscription<T>(s, system, user, schema, opts));
}

type LlmOutput = Structured<AnalysisResult> & { warnings: string[] };

export async function runLlm(s: LlmSettings, system: string, user: string): Promise<LlmOutput> {
  const out = await runStructured<ModelResult>(s, system, user, resultSchema());
  try {
    return { ...out, ...answersFromList(out.result) };
  } catch (e) {
    // The caller saves the failed session with the model's response (response.json) for the log.
    throw Object.assign(e as Error, { raw: out.raw });
  }
}

async function runApi<T>(s: LlmSettings, system: string, user: string, schema: object, opts: CallOptions): Promise<Structured<T>> {
  if (!s.apiKey) throw new Error(tr('Не задан API-ключ в настройках расширения.', 'No API key in the extension settings.'));
  const client = new Anthropic({ apiKey: s.apiKey });
  const out = await callApi<T>((params) => client.beta.messages.create(params), {
    model: s.model, effort: opts.effort ?? s.effort, system, user, schema, web: opts.web,
  });
  return { ...out, model: out.raw.model };
}

// Empty working dir so Claude Code picks up no project CLAUDE.md; flags strip tools, MCP servers,
// settings and slash commands, which cuts the request from ~55k to ~1k overhead tokens.
export const CLI_WORKDIR = path.join(os.tmpdir(), 'jobpanic-claude');

function runSubscription<T>(s: LlmSettings, system: string, user: string, schema: object, opts: CallOptions): Promise<Structured<T>> {
  const tools = opts.web ? ['--tools', 'WebSearch,WebFetch', '--allowedTools', 'WebSearch', 'WebFetch'] : ['--tools', ''];
  const args = [
    '-p',
    '--output-format', 'json',
    '--json-schema', JSON.stringify(schema),
    '--system-prompt', system,
    ...tools,
    '--no-session-persistence',
    '--setting-sources', '',
    '--strict-mcp-config',
    '--disable-slash-commands',
    '--model', s.model,
    '--effort', opts.effort ?? s.effort,
  ];
  return runClaude(args, user, opts.timeoutMs).then(({ code, out, err }) => {
    let parsed: any;
    try {
      parsed = JSON.parse(out);
    } catch {
      throw new Error(tr(`claude -p завершился с кодом ${code}: ${(err || out).slice(0, 2000)}`, `claude -p exited with code ${code}: ${(err || out).slice(0, 2000)}`));
    }
    if (parsed.is_error || !parsed.structured_output) {
      throw new Error(tr(`claude -p вернул ошибку: ${String(parsed.result ?? parsed.subtype).slice(0, 2000)}`, `claude -p returned an error: ${String(parsed.result ?? parsed.subtype).slice(0, 2000)}`));
    }
    const model = Object.keys(parsed.modelUsage ?? {})[0] ?? s.model;
    return { result: parsed.structured_output as T, raw: parsed, model, costUsd: rawCost(parsed) };
  });
}

/**
 * Without IPv6 of this computer's own (WSL), only IPv4 addresses are looked up: with two kinds claude gives each a fraction of a
 * second to connect, so on a slow network it could not read the list of connectors and started without Gmail (measured 2026-12-28).
 */
const ipv4Only = (): Record<string, string> =>
  Object.values(os.networkInterfaces()).flat().some((a) => a?.family === 'IPv6' && /^[23]/.test(a.address)) ? {} : { RES_OPTIONS: 'no-aaaa' };

/** Runs claude in the empty folder with this input; its output is for the caller to read (at the time limit, what there is of it: `out` of the error). */
export function runClaude(args: string[], input: string, timeoutMs = 300_000, env: Record<string, string> = {}): Promise<{ code: number | null; out: string; err: string }> {
  fs.mkdirSync(CLI_WORKDIR, { recursive: true });
  return new Promise((resolve, reject) => {
    const child = spawn(CLAUDE_BIN, args, { cwd: CLI_WORKDIR, stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, ...ipv4Only(), ...env } });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      reject(Object.assign(new Error(tr(`claude -p не ответил за ${Math.round(timeoutMs / 1000)} с.`, `claude -p did not answer within ${Math.round(timeoutMs / 1000)} s.`)), { out }));
    }, timeoutMs);
    child.stdout.setEncoding('utf8'); // a letter can be cut in two by the pieces
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(new Error(tr(`Не удалось запустить ${CLAUDE_BIN}: ${e.message}`, `Could not start ${CLAUDE_BIN}: ${e.message}`)));
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code, out, err });
    });
    // claude may exit before reading stdin (bad flag, auth): an EPIPE here must not crash the server;
    // the 'close' handler reports the failure.
    child.stdin.on('error', () => {});
    child.stdin.end(input);
  });
}
