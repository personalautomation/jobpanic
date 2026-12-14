import { afterEach, expect, it, vi } from 'vitest';
import { whenBack } from './companion-back.ts';

afterEach(() => (vi.useRealTimers(), vi.unstubAllGlobals()));

it('asks when the companion answers, and again until it gives its data', async () => {
  vi.useFakeTimers();
  const start = Date.now();
  vi.stubGlobal('fetch', async () => {
    if (Date.now() - start < 60_000) throw new TypeError('Failed to fetch');
    return Response.json({ ok: true });
  });
  const ask = vi.fn(async () => ask.mock.calls.length === 2);
  void whenBack({ companionUrl: 'http://companion' } as any, () => true, ask);
  await vi.advanceTimersByTimeAsync(59_000);
  expect(ask).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(2_000);
  expect(ask).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(120_000);
  expect(ask).toHaveBeenCalledTimes(2);
});
