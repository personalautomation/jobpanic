// The Anthropic API call without the SDK: the request and the reading of its answer are the same in the
// companion and in the extension, each sends it with its own client.
import { tr } from './i18n.ts';
import { withLog } from './problems.ts';
import { rawCost, sumCosts } from './price.ts';
import { RESUMES_END } from './prompt.ts';

interface ApiCall {
  model: string;
  effort: 'low' | 'medium' | 'high' | 'xhigh' | 'max';
  system: string;
  schema: object;
  user: string;
  /** Let the model search and read the web. */
  web?: boolean;
}

/** The API refuses a request with half a character in it: a text cut to a length in the middle of an emoji (each half becomes "�"). */
const wellFormed = <T>(x: T): T => JSON.parse(JSON.stringify(x), (_, v) => (typeof v === 'string' ? v.toWellFormed() : v));

/**
 * The rules are the same in every request: cached, a repeat within 5 minutes reads them at 1/10 of the price or less. The
 * resumes before them (RESUMES_END) change rarely: cached for an hour on their own (a write costs 2x, not 1.25x).
 */
export function systemBlocks(system: string): object[] {
  const cached = (text: string, ttl?: '1h') => ({ type: 'text', text, cache_control: { type: 'ephemeral', ...(ttl && { ttl }) } });
  const at = system.indexOf(RESUMES_END);
  if (at < 0) return [cached(system)];
  const end = at + RESUMES_END.length;
  return [cached(system.slice(0, end), '1h'), cached(system.slice(end))];
}

const base = (c: { model: string; system: string }) => ({
  model: c.model,
  max_tokens: 16000,
  betas: ['server-side-fallback-2026-07-01'],
  fallbacks: 'default',
  system: wellFormed(systemBlocks(c.system)),
});

/** A chat turn: the whole conversation, cached up to its end for the next question. Plain text, no schema. */
export const chatParams = (c: { model: string; effort: string; system: string; messages: unknown[] }) => ({
  ...base(c),
  cache_control: { type: 'ephemeral' },
  messages: wellFormed(c.messages),
  output_config: { effort: c.effort },
});

/** Throws a message for the user when the model refused. */
export function checkRefusal(msg: any): void {
  if (msg.stop_reason === 'refusal')
    throw withLog(new Error(tr(`Модель отказалась отвечать: ${msg.stop_details?.explanation ?? ''}`, `The model refused to answer: ${msg.stop_details?.explanation ?? ''}`)), `the model refused (${msg.stop_details?.category ?? 'no category'})`);
}

/** The JSON answer of a finished message; throws a message for the user when there is none. */
export function readAnswer<T>(msg: any): T {
  const content: { type: string; text: string }[] = msg?.content ?? [];
  checkRefusal(msg);
  if (msg.stop_reason === 'max_tokens') throw new Error(tr('Ответ обрезан по лимиту токенов.', 'The answer was cut off at the token limit.'));
  if (msg.stop_reason === 'schema_enforcement_failed')
    throw withLog(new Error(tr('Модель не смогла ответить в нужном формате. Попробуйте ещё раз.', 'The model could not answer in the required format. Try again.')), 'the answer did not match the schema');
  // The answer is the text after the last tool block; with web tools it can come in several text
  // blocks (citations split it), so join them rather than taking only the last one.
  const lastTool = content.findLastIndex((b) => b.type !== 'text');
  const texts = content.flatMap((b) => (b.type === 'text' ? [b.text] : []));
  const joined = content.slice(lastTool + 1).flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('');
  // Joined first (citations split the JSON), then the last block alone (a short preamble before it).
  for (const text of [joined, texts.at(-1)]) {
    if (!text) continue;
    try {
      return JSON.parse(text) as T;
    } catch {}
  }
  const shown = joined || texts.join('');
  throw withLog(new Error(tr(`Ответ модели не разобрался как JSON: ${shown.slice(0, 300)}`, `The model's answer is not valid JSON: ${shown.slice(0, 300)}`)), `the model's answer is not valid JSON (${shown.length} characters)`);
}

// The 20260209 tools (dynamic filtering) exist for Opus, Sonnet, Fable and Mythos; Haiku takes the
// earlier versions.
const webTools = (model: string) => {
  const basic = /haiku/i.test(model);
  return [
    { type: basic ? 'web_search_20250305' : 'web_search_20260209', name: 'web_search', max_uses: 6 },
    { type: basic ? 'web_fetch_20250910' : 'web_fetch_20260209', name: 'web_fetch', max_uses: 6 },
  ];
};

/**
 * One structured call, sent with the caller's client (`send` returns the whole message). `raw` is the last
 * round's message; `costUsd` covers every round. An answer that cannot be read throws with `raw` attached.
 */
export async function callApi<T>(send: (params: any) => Promise<any>, c: ApiCall): Promise<{ result: T; raw: any; costUsd: number | null }> {
  const messages: unknown[] = [{ role: 'user', content: wellFormed(c.user) }];
  let cost: number | null = 0;
  let resent = false;
  // Server tools may pause a long turn (pause_turn): send the partial answer back to let it continue.
  for (let round = 0; round < 4; round++) {
    const msg = await send({
      ...base(c),
      messages,
      output_config: { effort: c.effort, format: { type: 'json_schema', schema: c.schema } },
      ...(c.web ? { tools: webTools(c.model) } : {}),
    });
    cost = sumCosts([cost, rawCost(msg)]);
    if (msg.stop_reason === 'pause_turn') {
      messages.push({ role: 'assistant', content: msg.content });
      continue;
    }
    // The 5.6 models can end so (billed, the JSON cut short): the same request again can succeed, once.
    if (msg.stop_reason === 'schema_enforcement_failed' && !resent) {
      resent = true;
      continue;
    }
    try {
      return { result: readAnswer<T>(msg), raw: msg, costUsd: cost };
    } catch (e) {
      throw Object.assign(e as Error, { raw: msg });
    }
  }
  throw new Error(tr('Модель не закончила ответ.', 'The model did not finish its answer.'));
}
