// The phone's storage for `browser.storage` (web/browser.ts): one IndexedDB store, keys `<area>:<key>`.
const DB = 'jobpanic-web-storage';
const STORE = 'kv';

let opened: Promise<IDBDatabase> | undefined;
const db = () =>
  (opened ??= new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  }));

const done = <T>(r: IDBRequest<T>) => new Promise<T>((resolve, reject) => ((r.onsuccess = () => resolve(r.result)), (r.onerror = () => reject(r.error))));

export async function getAll(area: string): Promise<Record<string, unknown>> {
  const store = (await db()).transaction(STORE).objectStore(STORE);
  const range = IDBKeyRange.bound(`${area}:`, `${area}:\uffff`);
  const [keys, values] = await Promise.all([done(store.getAllKeys(range)), done(store.getAll(range))]);
  return Object.fromEntries(keys.map((k, i) => [String(k).slice(area.length + 1), values[i]]));
}

export async function getMany(area: string, keys: string[]): Promise<Record<string, unknown>> {
  const store = (await db()).transaction(STORE).objectStore(STORE);
  const got = await Promise.all(keys.map((k) => done(store.get(`${area}:${k}`))));
  return Object.fromEntries(keys.flatMap((k, i) => (got[i] === undefined ? [] : [[k, got[i]]])));
}

/** Writes and deletes (undefined) in one transaction; the old values, for onChanged. */
export async function write(area: string, items: Record<string, unknown>): Promise<Record<string, unknown>> {
  const tx = (await db()).transaction(STORE, 'readwrite');
  const store = tx.objectStore(STORE);
  const old = Object.fromEntries(await Promise.all(Object.keys(items).map(async (k) => [k, await done(store.get(`${area}:${k}`))] as const)));
  for (const [k, v] of Object.entries(items)) {
    if (v === undefined) store.delete(`${area}:${k}`);
    else store.put(v, `${area}:${k}`);
  }
  await new Promise<void>((resolve, reject) => ((tx.oncomplete = () => resolve()), (tx.onerror = () => reject(tx.error)), (tx.onabort = () => reject(tx.error))));
  return old;
}
