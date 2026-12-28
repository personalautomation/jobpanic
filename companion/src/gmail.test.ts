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

it('never repeats a run that did something, nor a letter whose call was made', async () => {
  runs.mockResolvedValue(output('trash_message', false, false));
  expect(await gmail('trash_message', [input])).toMatchObject({ results: [{ data: {} }], costUsd: 0.5 });
  expect(runs).toHaveBeenCalledTimes(1);

  runs.mockReset().mockResolvedValue(output('send_message', false, true));
  await expect(gmail('send_message', [input])).rejects.toThrow('Gmail');
  expect(runs).toHaveBeenCalledTimes(1);
});

it('sends a letter in a second run only when the first came to its end without a call', async () => {
  const without = (type: string) => {
    const run = output('send_message', false, true);
    return { ...run, out: run.out.split('\n').filter((l) => JSON.parse(l).type !== type).join('\n') };
  };
  const idle = without('assistant');
  runs.mockResolvedValueOnce(idle).mockResolvedValueOnce(output('send_message', true, false));
  expect(await gmail('send_message', [input])).toMatchObject({ results: [{ data: {} }], costUsd: 1 });
  expect(runs).toHaveBeenCalledTimes(2);

  // Cut off before its end: what it did is not known.
  runs.mockReset().mockResolvedValue({ ...idle, out: idle.out.split('\n').slice(0, -1).join('\n') });
  await expect(gmail('send_message', [input])).rejects.toThrow('Gmail');
  expect(runs).toHaveBeenCalledTimes(1);
});

it('a letter whose run was cut off after the call is never said to be not sent, nor sent again', async () => {
  const run = output('send_message', false, false);
  runs.mockResolvedValue({ ...run, out: run.out.split('\n').slice(0, 2).join('\n') });
  expect((await gmail('send_message', [input])).results).toEqual([{ error: expect.stringContaining('вызов сделан') }]);
  expect(runs).toHaveBeenCalledTimes(1);
});
