import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { rawCost } from '../../shared/price.ts';
import { readFileCosts, sessionCosts, setChatCost } from './cost.ts';
import { setSessionDoc } from './session-docs.ts';

describe('sessionCosts', () => {
  const meta = (id: string, costUsd?: number) => setSessionDoc(id, 'meta.json', { id, status: 'ok', costUsd });

  it('sums the call, the search and the chat; unknown when any part is', () => {
    meta('a', 0.1);
    meta('b', 0.1);
    meta('c');
    meta('d', 0.1);
    setSessionDoc('b', 'source-web.json', { costUsd: 0.2 });
    setChatCost('b', [{ costUsd: 0.3 }, { costUsd: 0.4 }]);
    setSessionDoc('d', 'source-web.json', { raw: { total_cost_usd: 1 } }); // saved before its price was
    const costs = sessionCosts();
    expect(costs.get('a')).toBeCloseTo(0.1);
    expect(costs.get('b')).toBeCloseTo(1);
    expect(costs.get('c')).toBeNull();
    expect(costs.get('d')).toBeCloseTo(1.1);
    setChatCost('a', [{ costUsd: null }]);
    expect(sessionCosts().get('a')).toBeNull();
  });

  it('reads the older analyses\' files once; a chat saved meanwhile keeps its price', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-cost-'));
    const file = (id: string, name: string, v: unknown) => (fs.mkdirSync(path.join(root, id), { recursive: true }), fs.writeFileSync(path.join(root, id, name), JSON.stringify(v)));
    meta('a');
    meta('b', 0.1);
    file('a', 'response.json', { total_cost_usd: 0.5 });
    file('b', 'chat.json', { turns: [{ costUsd: 0.2 }] });
    const reading = readFileCosts(root);
    setChatCost('b', [{ costUsd: 0.2 }, { costUsd: 0.2 }]);
    await reading;
    expect(sessionCosts().get('a')).toBeCloseTo(0.5);
    expect(sessionCosts().get('b')).toBeCloseTo(0.5);
    file('a', 'chat.json', { turns: [{ costUsd: 1 }] });
    await readFileCosts(root);
    expect(sessionCosts().get('a')).toBeCloseTo(0.5);
    fs.rmSync(root, { recursive: true, force: true });
  });
});

describe('rawCost', () => {
  it('prices a cache write for an hour at 2x input', () => {
    const raw = { model: 'claude-opus-5-5', usage: { input_tokens: 0, cache_creation_input_tokens: 1_000_000, cache_creation: { ephemeral_1h_input_tokens: 1_000_000 }, output_tokens: 0 } };
    expect(rawCost(raw)).toBeCloseTo(8, 6);
  });

  it('prices API usage: input, cache write 1.25x, cache read, output, web searches', () => {
    const raw = {
      model: 'claude-opus-5-5',
      usage: { input_tokens: 1_000_000, cache_creation_input_tokens: 1_000_000, cache_read_input_tokens: 1_000_000, output_tokens: 1_000_000, server_tool_use: { web_search_requests: 3 } },
    };
    expect(rawCost(raw)).toBeCloseTo(4 + 5 + 0.2 + 20 + 0.03, 6);
  });
  it('prices the 5.6 models as themselves, not as the 5 their names start with', () => {
    const usage = { input_tokens: 1_000_000, cache_read_input_tokens: 1_000_000, output_tokens: 1_000_000 };
    expect(rawCost({ model: 'claude-opus-5-6', usage })).toBeCloseTo(4 + 0.2 + 20, 6);
    expect(rawCost({ model: 'claude-sonnet-5-6', usage })).toBeCloseTo(2 + 0.1 + 10, 6);
  });
  it('sums iterations, each at its own model (a fallback)', () => {
    const raw = {
      model: 'claude-sonnet-5-5',
      usage: { iterations: [{ input_tokens: 1_000_000, output_tokens: 0, model: null }, { input_tokens: 1_000_000, output_tokens: 0, model: 'claude-opus-4-8' }] },
    };
    expect(rawCost(raw)).toBeCloseTo(2 + 5, 6);
  });
  it('claude -p reports its own total; an unknown model gives null', () => {
    expect(rawCost({ total_cost_usd: 0.12 })).toBe(0.12);
    expect(rawCost({ model: 'gpt-x', usage: { input_tokens: 1 } })).toBeNull();
  });
});
