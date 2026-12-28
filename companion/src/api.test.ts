import { describe, expect, it } from 'vitest';
import { callApi, chatParams } from '../../shared/api.ts';

const message = (stop_reason: string, text: string) => ({
  model: 'claude-sonnet-5-6', stop_reason, content: [{ type: 'thinking', thinking: '', signature: 's' }, { type: 'text', text }],
  usage: { input_tokens: 1_000_000, output_tokens: 0 },
});
const call = async (replies: object[]) => {
  const sent: any[] = [];
  const out = callApi<{ a: number }>(async (p) => (sent.push(structuredClone(p)), replies[sent.length - 1]), { model: 'claude-sonnet-5-6', effort: 'medium', system: 's', user: 'u', schema: {} });
  return { sent, out: await out.catch((e) => e) };
};

describe('callApi: an answer that did not match the schema', () => {
  it('is asked again once, the same request; both are paid for', async () => {
    const { sent, out } = await call([message('schema_enforcement_failed', '{"a":'), message('end_turn', '{"a":1}')]);
    expect(out.result).toEqual({ a: 1 });
    expect(out.costUsd).toBeCloseTo(4, 6);
    expect(sent[1]).toEqual(sent[0]);
  });
  it('twice is an error, even when its text is whole JSON', async () => {
    const { sent, out } = await call([message('schema_enforcement_failed', '{"a":1}'), message('schema_enforcement_failed', '{"a":1}')]);
    expect(sent).toHaveLength(2);
    expect(out).toBeInstanceOf(Error);
    expect(out.raw.stop_reason).toBe('schema_enforcement_failed');
  });
});

it('half an emoji, left by a cut text, never goes to the API', async () => {
  const cut = 'Join us 🚀'.slice(0, -1);
  const sent: any[] = [];
  await callApi(async (p) => (sent.push(p), message('end_turn', '{}')), { model: 'claude-sonnet-5-6', effort: 'low', system: cut, user: `${cut} 🚀`, schema: {} });
  sent.push(chatParams({ model: 'claude-sonnet-5-6', effort: 'low', system: 's', messages: [{ role: 'user', content: cut }] }));
  expect(JSON.stringify(sent)).not.toMatch(/\\ud[89a-f]/i);
  expect(sent[0].messages[0].content).toBe('Join us � 🚀');
});
