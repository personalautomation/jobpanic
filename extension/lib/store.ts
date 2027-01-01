// The extension's own memory (IndexedDB, shared by its pages and the background): what the analysis needs
// to work without the companion. Used by the background only, so the writes have one owner.
import type { Chat, ChatContext } from '../../shared/chat.ts';
import { type SavedForm, mergeRequests } from '../../shared/forms.ts';
import type { Handoff, MemoryEntry } from '../../shared/handoff.ts';
import type { Mark } from '../../shared/marks.ts';
import type { Analysed } from '../../shared/match.ts';
import type { Application, HistoryData } from './companion.ts';
import type { Rules } from '../../shared/prompt.ts';
import type { SourceResult, WebSearch } from '../../shared/source.ts';
import { DATA_CHANGED } from './marks-of.ts';
import { logProblem } from './problems.ts';
import { timed } from './perf.ts';
import { type PreparedForm, missedLazy, wrongLanguage } from '../../shared/form-prep.ts';

/** What the search for the original posting found, waiting for the companion. */
export interface Search {
  /** The analysis's stable id. */
  id: string;
  /** Changes with every new part. */
  rev: string;
  parts: { source?: SourceResult; web?: WebSearch };
}

/** A form the user filled in, waiting for the companion; `id` and `rev` as in a search. */
export type WaitingForm = SavedForm & { id: string; rev: string };

/** The key of what must survive the companion giving the analysis its session id (contexts, chats, searches). */
export const stableId = (row: Pick<Analysed, 'id' | 'clientId'>) => row.clientId ?? row.id;

let opened: Promise<IDBDatabase> | undefined;

function open(): Promise<IDBDatabase> {
  opened ??= new Promise<IDBDatabase>((resolve, reject) => {
    const r = indexedDB.open('jobpanic', 5);
    r.onupgradeneeded = (e) => {
      if (e.oldVersion < 1) {
        r.result.createObjectStore('vacancies', { keyPath: 'id' });
        r.result.createObjectStore('answers');
        r.result.createObjectStore('outbox', { keyPath: 'clientId' });
        r.result.createObjectStore('kv');
      }
      if (e.oldVersion < 2) {
        r.result.createObjectStore('contexts');
        r.result.createObjectStore('chats', { keyPath: 'id' });
        // One mark of a kind per analysis: a new click replaces the one still waiting.
        r.result.createObjectStore('marks', { keyPath: ['id', 'kind'] });
      }
      if (e.oldVersion < 3) {
        const searches = r.result.createObjectStore('searches', { keyPath: 'id' });
        // Until now a search was kept in its queued analysis.
        const items = r.transaction!.objectStore('outbox').getAll();
        items.onsuccess = () => {
          for (const { clientId, source, web } of items.result as (Handoff & Search['parts'])[])
            if (source || web) searches.put({ id: clientId, rev: crypto.randomUUID(), parts: { ...(source && { source }), ...(web && { web }) } } satisfies Search);
        };
      }
      if (e.oldVersion < 4) r.result.createObjectStore('forms', { keyPath: 'id' });
      // The forms prepared ahead (lib/form-prep.ts), by the analysis's stable id.
      if (e.oldVersion < 5) r.result.createObjectStore('preps', { keyPath: 'id' });
    };
    r.onsuccess = () => {
      // Never hold up a newer version's upgrade.
      r.result.onversionchange = () => {
        r.result.close();
        opened = undefined;
      };
      resolve(r.result);
    };
    r.onerror = () => reject(r.error);
  }).catch((e) => {
    opened = undefined; // the next call tries again
    throw e;
  });
  return opened;
}

const NAMES = ['vacancies', 'answers', 'outbox', 'kv', 'contexts', 'chats', 'marks', 'searches', 'forms', 'preps'] as const;
type Stores = Record<(typeof NAMES)[number], IDBObjectStore> & { touched?: boolean };

/** One transaction over every store: all of `work`'s writes happen, or none. Resolves with its request's result. A slow one is in the log of times (`what`). */
const tx = <T>(mode: IDBTransactionMode, work: (s: Stores) => IDBRequest<T> | void, what: string = mode): Promise<T> =>
  timed('step', `browser's memory ${what}`, () => transact(mode, work), 50);

async function transact<T>(mode: IDBTransactionMode, work: (s: Stores) => IDBRequest<T> | void): Promise<T> {
  const db = await open();
  return new Promise<T>((resolve, reject) => {
    const t = db.transaction(NAMES, mode);
    const stores = Object.fromEntries(NAMES.map((n) => [n, t.objectStore(n)])) as Record<string, IDBObjectStore> as Stores;
    const req = work(stores);
    t.oncomplete = () => {
      if (stores.touched) void browser.storage.local.set({ [DATA_CHANGED]: crypto.randomUUID() }).catch((e) => logProblem('pages not told of a change', e));
      resolve(req?.result as T);
    };
    t.onabort = () => reject(t.error);
  });
}

/**
 * What the dashboard's data is known by, so that what did not change is neither read nor sent to a page again: `id` changes
 * with anything in it, `analyses` with the analyses and their answers (the big part). Kept beside the data, in the same
 * transaction: on the phone each page has an engine of its own. `at`: when the companion last gave the history.
 */
export interface Revision {
  id: string;
  analyses: string;
  at: string;
}
export const getRevision = () => tx<Revision | undefined>('readonly', (s) => s.kv.get('revision'));

/** Once in a transaction that changes what `readDashboard` (lib/engine.ts) reads: the pages are told after it. */
function touch(s: Stores, analyses: boolean, at?: string): void {
  if (s.touched) return; // once a transaction: none of them mixes the two kinds of `analyses`
  s.touched = true;
  const id = crypto.randomUUID();
  then(s.kv.get('revision'), (old?: Revision) =>
    s.kv.put({ id, analyses: analyses || !old ? id : old.analyses, at: at ?? old?.at ?? '' } satisfies Revision, 'revision'));
}

/** Every store as [key, value] pairs, for moving the extension (lib/transfer.ts). */
export async function dumpStores(): Promise<Record<string, [IDBValidKey, unknown][]>> {
  const out: Record<string, [IDBValidKey, unknown][]> = {};
  await tx('readonly', (s) => {
    for (const n of NAMES) {
      then(s[n].getAllKeys(), (keys) => then(s[n].getAll(), (values) => (out[n] = keys.map((k, i) => [k, values[i]]))));
    }
  });
  return out;
}

/** Puts back what `dumpStores` gave, over what is here (a new install: little or nothing). */
export const restoreStores = (dump: Record<string, [IDBValidKey, unknown][]>) =>
  tx('readwrite', (s) => {
    for (const n of NAMES) {
      for (const [k, v] of dump[n] ?? []) {
        if (s[n].keyPath === null) s[n].put(v, k);
        else s[n].put(v);
      }
    }
    touch(s, true);
  });

/** Goes on with the request's result, in the same transaction. */
function then<T>(request: IDBRequest<T>, next: (result: T) => unknown): void {
  request.onsuccess = () => next(request.result);
}

/** The answers are kept apart from what repeats are found by: they are bigger and read one at a time. */
function put(s: Stores, { data, ...row }: MemoryEntry) {
  // Made here, saved by the companion under its own id: the same analysis, one entry.
  if (row.clientId && row.clientId !== row.id) {
    s.vacancies.delete(row.clientId);
    s.answers.delete(row.clientId);
  }
  s.vacancies.put(row);
  // The companion's copy has no search that is still waiting here.
  then(s.searches.get(stableId(row)), (search?: Search) => s.answers.put({ ...data, ...search?.parts }, row.id));
  touch(s, true);
}

/** Only the ids (their keys): the rest is big. */
const listIds = (name: 'vacancies' | 'outbox' | 'contexts') => tx('readonly', (s) => s[name].getAllKeys() as IDBRequest<string[]>);
export const listVacancyIds = () => listIds('vacancies');
export const listOutboxIds = () => listIds('outbox');
export const listContextIds = () => listIds('contexts');

/**
 * A big part of the memory, read again only when it changed (`Revision`): a status, a repeat, a page each ask for it, and
 * taking it out of the database again costs more than all the rest. One object for all: never changed by who reads it.
 */
function kept<T>(what: string, versionOf: (r: Revision) => string, request: (s: Stores) => IDBRequest<T>): () => Promise<T> {
  let last: { version: string; value: T } | undefined;
  return async () => {
    let now: typeof last;
    await tx('readonly', (s) =>
      then(s.kv.get('revision'), (r?: Revision) => {
        const version = r ? versionOf(r) : '';
        if (version && last?.version === version) now = last;
        else then(request(s), (value) => (now = { version, value }));
      }), what);
    last = now;
    return now!.value;
  };
}

export const listVacancies = kept<Analysed[]>('analyses', (r) => r.analyses, (s) => s.vacancies.getAll());
export const getAnswer = (id: string) => tx<MemoryEntry['data'] | undefined>('readonly', (s) => s.answers.get(id));
export const listAnswers = () => tx<MemoryEntry['data'][]>('readonly', (s) => s.answers.getAll(), 'answers');
export const listOutbox = () => tx<Handoff[]>('readonly', (s) => s.outbox.getAll());
export const getRules = () => tx<Rules | undefined>('readonly', (s) => s.kv.get('rules'));
export const putRules = (r: Rules) => tx('readwrite', (s) => void s.kv.put(r, 'rules'));

/** A new analysis: remembered (unless it failed) and queued for the companion, in one step. */
export const addAnalysis = (item: Handoff, entry?: MemoryEntry, context?: ChatContext) =>
  tx('readwrite', (s) => {
    s.outbox.put(item);
    if (entry) put(s, entry);
    if (context) s.contexts.put(context, item.clientId);
  });

/** The companion saved it: out of the queue, its entry gets the session's id. */
export const handedOff = (clientId: string, entry?: MemoryEntry) =>
  tx('readwrite', (s) => {
    s.outbox.delete(clientId);
    if (entry) put(s, entry);
  });

/**
 * A part of the search (by session id or clientId): queued with the parts that came before, and added to the
 * browser's copy of the answer. One transaction: the analysis may get its session id at any moment.
 */
export const addSearch = (id: string, parts: Search['parts']) =>
  tx('readwrite', (s) =>
    then(s.vacancies.getAll(), (rows: Analysed[]) => {
      const row = rows.find((v) => v.id === id || v.clientId === id);
      const key = row ? stableId(row) : id;
      then(s.searches.get(key), (old?: Search) => s.searches.put({ id: key, rev: crypto.randomUUID(), parts: { ...old?.parts, ...parts } } satisfies Search));
      if (row) then(s.answers.get(row.id), (data?: MemoryEntry['data']) => data && s.answers.put({ ...data, ...parts }, row.id));
      if (row) touch(s, true);
    }),
  );
export const listSearches = () => tx<Search[]>('readonly', (s) => s.searches.getAll());
/** Only as it was sent: one with a newer part stays. */
export const dropSearch = ({ id, rev }: Search) =>
  tx('readwrite', (s) => then(s.searches.get(id), (now?: Search) => now?.rev === rev && s.searches.delete(id)));

/** The whole record every time; of its pages (those after a press and its requests too) only the new ones, so those that still wait are kept. */
export const putForm = (form: SavedForm) =>
  tx('readwrite', (s) =>
    then(s.forms.get(form.record.id), (old?: WaitingForm) => {
      const after = { ...old?.after, ...form.after };
      const network = mergeRequests(old?.network, form.network);
      s.forms.put({
        id: form.record.id, rev: crypto.randomUUID(), record: form.record,
        pages: { ...old?.pages, ...form.pages }, owner: form.owner ?? old?.owner,
        ...(!!Object.keys(after).length && { after }), ...(!!network.length && { network }),
      } satisfies WaitingForm);
    }),
  );
export const listForms = () => tx<WaitingForm[]>('readonly', (s) => s.forms.getAll());
/** Only as it was sent. */
export const dropForm = ({ id, rev }: WaitingForm) =>
  tx('readwrite', (s) => then(s.forms.get(id), (now?: WaitingForm) => now?.rev === rev && s.forms.delete(id)));

export const remember = (entries: MemoryEntry[]) =>
  tx('readwrite', (s) => entries.forEach((e) => put(s, e)));

/** When the analyses made ahead were shown to the user (the companion's shown.json): an attribute of each row. */
export const putShown = (shown: Record<string, string>) =>
  tx('readwrite', (s) =>
    then(s.vacancies.getAll(), (rows: MemoryEntry[]) => {
      const changed = rows.filter((row) => row.ahead && shown[row.id] && row.shownAt !== shown[row.id]);
      for (const row of changed) s.vacancies.put({ ...row, shownAt: shown[row.id] });
      if (changed.length) touch(s, true);
    }),
  );

/**
 * One made ahead is shown to the user now (by session id or clientId): on the dashboard from here on. Still in the queue, it
 * goes to the companion as any other analysis.
 */
export async function shownNow(id: string): Promise<void> {
  const row = (await findRow(id)) as MemoryEntry | undefined;
  if (!row?.ahead || row.shownAt) return;
  await putShown({ [row.id]: new Date().toISOString() });
  const { clientId } = row;
  if (clientId) await tx('readwrite', (s) => then(s.outbox.get(clientId), (item?: Handoff) => item?.ahead && s.outbox.put({ ...item, ahead: undefined })));
}

/** Analyses deleted from the log. Their chats stay: they were paid for, and some may not be saved yet. */
export async function forget(ids: string[]): Promise<void> {
  if (!ids.length) return;
  const gone = new Set(ids);
  const rows = (await listVacancies()).filter((v) => gone.has(v.id));
  if (!rows.length) return;
  await tx('readwrite', (s) => {
    rows.forEach((row) => {
      s.vacancies.delete(row.id);
      s.answers.delete(row.id);
      s.contexts.delete(stableId(row));
      s.preps.delete(stableId(row));
    });
    touch(s, true);
  });
}

/** The analysis by its session id or clientId. */
export const findRow = async (id: string) => (await listVacancies()).find((v) => v.id === id || v.clientId === id);

export const getContext = (key: string) => tx<ChatContext | null | undefined>('readonly', (s) => s.contexts.get(key));
/** Null: the companion has nothing to chat about for it (not asked for again). */
export const putContexts = (list: [string, ChatContext | null][]) => tx('readwrite', (s) => list.forEach(([k, c]) => s.contexts.put(c, k)));

export const getChat = (id: string) => tx<Chat | undefined>('readonly', (s) => s.chats.get(id));
export const putChat = (c: Chat) => tx('readwrite', (s) => void s.chats.put(c));
export const listChats = () => tx<Chat[]>('readonly', (s) => s.chats.getAll());

/** Read and written in one transaction: an answer that came while the older turns were being sent is kept. */
export const chatSaved = (id: string, saved: number) =>
  tx('readwrite', (s) => then(s.chats.get(id), (chat?: Chat) => chat && s.chats.put({ ...chat, saved })));

export const listMarks = () => tx<Mark[]>('readonly', (s) => s.marks.getAll());
export const putMark = (m: Mark) =>
  tx('readwrite', (s) => {
    s.marks.put(m);
    touch(s, false);
  });
/**
 * Applications as the companion has just changed them, into the copy of the history, and the marks they have out
 * of the queue: in one step, so that a sent application is always known here. Of the marks only those that were
 * sent: one clicked again meanwhile has another time and stays.
 */
export const putApplications = (changed: Application[], settled: Mark[] = []) =>
  tx('readwrite', (s) => {
    for (const m of settled) then(s.marks.get([m.id, m.kind]), (now?: Mark) => now?.at === m.at && s.marks.delete([m.id, m.kind]));
    if (changed.length || settled.length) touch(s, false);
    const folders = new Set(changed.map((a) => a.folder));
    if (changed.length)
      then(s.kv.get('history'), (h?: HistoryData) =>
        s.kv.put({ rows: [], at: '', ...h, applications: [...changed, ...(h?.applications ?? []).filter((a) => !folders.has(a.folder))] }, 'history'));
  });

export const getHistory = kept<(HistoryData & { at: string }) | undefined>('history', (r) => `${r.id} ${r.at}`, (s) => s.kv.get('history'));
/** Each sync brings it: the same as before changes only its time. */
export const putHistory = (h: HistoryData) =>
  tx('readwrite', (s) => {
    const at = new Date().toISOString();
    then(s.kv.get('history'), (old?: HistoryData & { at: string }) =>
      then(s.kv.get('revision'), (rev?: Revision) => {
        s.kv.put({ ...h, at }, 'history');
        if (rev && JSON.stringify({ ...h, at: '' }) === JSON.stringify({ ...old, at: '' })) s.kv.put({ ...rev, at }, 'revision');
        else touch(s, false, at);
      }));
  });

/**
 * The forms prepared ahead. One made before its analysis got a session id gets it here: an application names its analyses by it.
 */
export const listPreps = async (): Promise<PreparedForm[]> => {
  const [preps, rows] = await Promise.all([tx<PreparedForm[]>('readonly', (s) => s.preps.getAll()), listVacancies()]);
  const idOf = new Map(rows.flatMap((r) => (r.clientId && r.clientId !== r.id ? [[r.clientId, r.id] as const] : [])));
  return preps.filter((p) => !wrongLanguage(p) && !missedLazy(p)).map((p) => (idOf.has(p.id) ? { ...p, sessionId: idOf.get(p.id) } : p));
};
export const putPrep = (p: PreparedForm) => tx('readwrite', (s) => void s.preps.put(p));
