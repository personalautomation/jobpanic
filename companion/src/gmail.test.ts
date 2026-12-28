import { beforeEach, expect, it, vi } from 'vitest';
import { gmail, readCalls } from './gmail.ts';
import { runClaude } from './llm.ts';

vi.mock('./llm.ts', () => ({ CLI_WORKDIR: '/tmp/none', runClaude: vi.fn() }));

const input = { messageId: 'A' };
const lost = { lost: true, error: expect.stringContaining('вызов сделан') };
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
  expect((await gmail('send_message', [input])).results).toEqual([lost]);
  expect(runs).toHaveBeenCalledTimes(1);
});

it('at the time limit, what a run did in Gmail until then is still read', async () => {
  const { out } = output('send_message', true, false);
  runs.mockRejectedValue(Object.assign(new Error('300 s'), { out: out.split('\n').slice(0, 2).join('\n') }));
  expect((await gmail('send_message', [input])).results).toEqual([lost]);
  runs.mockRejectedValue(Object.assign(new Error('300 s'), { out: out.split('\n')[0] }));
  await expect(gmail('send_message', [input])).rejects.toThrow('300 s');
});

const T = 'mcp__claude_ai_Gmail__';
const lines = (tool: string, ...made: [string, object, boolean][]) => [
  { type: 'system', subtype: 'init', tools: [T + tool] },
  ...made.flatMap(([id, input, done]) => [
    { type: 'assistant', message: { content: [{ type: 'tool_use', id, name: T + tool, input }] } },
    ...(done ? [{ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, content: '{}' }] } }] : []),
  ]),
].map((l) => JSON.stringify(l)).join('\n');
const [A, B, C, X] = ['A', 'B', 'C', 'X'].map((messageId) => ({ messageId })) as [typeof input, typeof input, typeof input, typeof input];
const notMade = { error: expect.stringContaining('вызов не сделан') };

it('a run cut off: only the calls made are said to be made, one nobody asked for by its own input', () => {
  expect(readCalls(lines('trash_message', ['1', A, true], ['2', B, false]), `${T}trash_message`, [A, B, C])).toMatchObject({ results: [{ data: {} }, lost, notMade], unasked: [] });
  expect(readCalls(lines('trash_message', ['1', X, false]), `${T}trash_message`, [A])).toMatchObject({ results: [notMade], unasked: [{ input: X, result: lost }] });
  expect(readCalls(lines('search_threads', ['1', A, false]), `${T}search_threads`, [A])).toMatchObject({ results: [notMade], unasked: [] }); // changes nothing
});

it('the same letter sent twice in a run is journaled, the same trash is not', () => {
  expect(readCalls(lines('send_message', ['1', A, false], ['2', A, false]), `${T}send_message`, [A])).toMatchObject({ results: [lost], unasked: [{ input: A, result: lost }] });
  expect(readCalls(lines('send_message', ['1', A, true], ['2', A, true]), `${T}send_message`, [A]).unasked).toEqual([{ input: A, result: { data: {} } }]);
  expect(readCalls(lines('trash_message', ['1', A, true], ['2', A, true]), `${T}trash_message`, [A]).unasked).toEqual([]);
});
