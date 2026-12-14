import { beforeEach, expect, it, vi } from 'vitest';
import { gmail } from './gmail.ts';
import { runClaude } from './llm.ts';

vi.mock('./llm.ts', () => ({ CLI_WORKDIR: '/tmp/none', runClaude: vi.fn() }));

const input = { messageId: 'A' };
/** The output of one run of claude -p, with or without the connector at its start, whose only call got this result. */
const output = (name: string, atStart: boolean, isError: boolean) => {
  const tool = `mcp__claude_ai_Gmail__${name}`;
  const lines = [
    { type: 'system', subtype: 'init', tools: atStart ? [tool] : [] },
    { type: 'assistant', message: { content: [{ type: 'tool_use', id: '1', name: tool, input }] } },
    { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: '1', content: isError ? 'No such tool available' : '{}', is_error: isError }] } },
    { type: 'result', total_cost_usd: 0.5 },
  ];
  return { code: 0, err: '', out: lines.map((l) => JSON.stringify(l)).join('\n') };
};
const runs = vi.mocked(runClaude);

beforeEach(() => {
  runs.mockReset();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

it('tries once more when a run started without the connector', async () => {
  runs.mockResolvedValueOnce(output('trash_message', false, true)).mockResolvedValueOnce(output('trash_message', true, false));
  expect(await gmail('trash_message', [input])).toMatchObject({ results: [{ data: {} }], costUsd: 1 });

  runs.mockReset().mockResolvedValue(output('trash_message', false, true));
  await expect(gmail('trash_message', [input])).rejects.toThrow('Gmail');
  expect(runs).toHaveBeenCalledTimes(2);
});

it('never repeats a run that did something, nor a letter', async () => {
  runs.mockResolvedValue(output('trash_message', false, false));
  expect(await gmail('trash_message', [input])).toMatchObject({ results: [{ data: {} }], costUsd: 0.5 });
  expect(runs).toHaveBeenCalledTimes(1);

  runs.mockReset().mockResolvedValue(output('send_message', false, true));
  await expect(gmail('send_message', [input])).rejects.toThrow('Gmail');
  expect(runs).toHaveBeenCalledTimes(1);
});
