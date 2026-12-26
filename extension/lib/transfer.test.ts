import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, expect, it, vi } from 'vitest';

let local: Record<string, unknown>;
let kept: string | null;

function fresh() {
  vi.resetModules();
  vi.stubGlobal('indexedDB', new IDBFactory());
  local = {};
  vi.stubGlobal('browser', {
    storage: { local: { get: async (k: string | null) => (k === null ? { ...local } : { [k]: local[k] }), set: async (v: object) => void Object.assign(local, v) } },
  });
}

beforeEach(() => {
  kept = null;
  vi.stubGlobal('fetch', async (_url: string, init?: RequestInit) => {
    if (init?.method === 'POST') kept = String(init.body);
    if (init?.method === 'DELETE') kept = null;
    return new Response(init?.method ? '{"ok":true}' : (kept ?? '{"none":true}'), { status: 200 });
  });
});

it('a move of the extension takes every store and setting along, and the copy is deleted', async () => {
  fresh();
  local.settings = { apiKey: 'k', uiLanguage: 'en' };
  let store = await import('./store.ts');
  await store.putRules({ x: 1 } as never);
  await store.putMark({ id: 'S1', kind: 'applied', value: true, at: '2026-12-18T10:00:00.000Z' } as never);
  await store.putContexts([['C1', { system: 's' } as never]]);
  const before = await store.dumpStores();
  await (await import('./transfer.ts')).saveForMove();

  fresh(); // another extension: empty storage
  expect(await (await import('./transfer.ts')).restoreAfterMove()).toBe(true);
  store = await import('./store.ts');
  // All but the revision: the pages must read what was put back.
  const { kv, ...rest } = await store.dumpStores();
  const { kv: kvBefore, ...restBefore } = before;
  const data = (list?: [IDBValidKey, unknown][]) => list?.filter(([k]) => k !== 'revision');
  expect(rest).toEqual(restBefore);
  expect(data(kv)).toEqual(data(kvBefore));
  expect(local.settings).toEqual({ apiKey: 'k', uiLanguage: 'en' });
  expect(kept).toBeNull();

  fresh();
  expect(await (await import('./transfer.ts')).restoreAfterMove()).toBe(false); // a plain install
});
