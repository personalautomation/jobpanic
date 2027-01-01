import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PageCapture } from './extract.ts';

const words = (p: string) => Array.from({ length: 80 }, (_, i) => `${p}${i}`).join(' ');
const page = (url: string, text = words('alpha')): PageCapture => ({ url, pageTitle: '', title: 'PM', company: 'Acme', header: '', description: text, source: 'page' });
const IDS = ['q1', 'q2', 'q3', 'q4', 'q5', 'q6', 'q7_crypto', 'q7_banking', 'q8', 'q9', 'q10'];
const ANSWER = {
  vacancy: { title: 'PM', company: 'Acme', location: 'Lisbon', position: 'PM' },
  answers: IDS.map((id) => ({ id, answer: 'yes', confidence: 90, justification: 'x', quotes: [] })),
  keywords: [],
  looking_for: 'The company is looking for a PM',
};

/** The API's stream, as the real SDK reads it. */
function sse(text: string): Response {
  const events = [
    { type: 'message_start', message: { id: 'm', type: 'message', role: 'assistant', model: 'claude-haiku-5-5', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 1 } } },
    { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } },
    { type: 'content_block_stop', index: 0 },
    { type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 20 } },
    { type: 'message_stop' },
  ];
  return new Response(events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(''), { headers: { 'content-type': 'text/event-stream' } });
}

/** What the pages and the background keep in storage.local. */
let stored: Record<string, any>;
let up: boolean;
let apiCalls: any[];
let apiReply: () => Response;
let companion: Record<string, (body: any) => unknown>;
let handoffs: any[];
/** What came to /sessions/:id/source. */
let searches: any[];
let engine: typeof import('./engine.ts');

beforeEach(async () => {
  vi.resetModules(); // as after the background worker is stopped and started
  vi.stubGlobal('indexedDB', new IDBFactory());
  stored = { settings: { provider: 'api', apiKey: 'k', model: 'claude-haiku-5-5', effort: 'low', companionUrl: 'http://companion' } };
  vi.stubGlobal('navigator', { locks: { request: (_: string, job: () => unknown) => job() } });
  vi.stubGlobal('browser', {
    storage: { local: { get: async (k: string | string[]) => Object.fromEntries([k].flat().filter((x) => x in stored).map((x) => [x, stored[x]])), set: async (v: object) => void Object.assign(stored, v), remove: async (k: string | string[]) => [k].flat().forEach((x) => delete stored[x]) } },
    runtime: { getPlatformInfo: async () => ({}) },
  });
  up = false;
  apiCalls = [];
  handoffs = [];
  searches = [];
  apiReply = () => sse(JSON.stringify(ANSWER));
  companion = {
    '/user-marks': () => ({ rows: [], seq: 0, from: '' }),
    '/handoff': ({ item }) => {
      handoffs.push(item);
      const data = { sessionId: `S-${item.page.url}`, sessionPath: 'C:\\s', clientId: item.clientId, model: 'm', result: ANSWER, template: 'standard', warnings: [], report: 'r', source: null };
      return { sessionId: data.sessionId, answer: { ...data, cvFile: 'cv.docx', cached: false, previous: {} } };
    },
  };
  vi.stubGlobal('fetch', async (input: any, init?: any) => {
    const url = String(input?.url ?? input);
    if (url.includes('api.anthropic.com')) {
      apiCalls.push(JSON.parse(init.body));
      return apiReply();
    }
    if (!up) throw new TypeError('connection refused');
    const { pathname } = new URL(url);
    const body = init?.body && JSON.parse(init.body);
    const id = pathname.match(/^\/sessions\/(.+)\/source$/)?.[1];
    if (id && !companion[pathname]) return Response.json({ ok: searches.push({ id: decodeURIComponent(id), source: body.result, web: body.web }) });
    const reply = companion[pathname];
    const r = await reply?.(body);
    if (r instanceof Response) return r;
    return reply ? Response.json(r) : Response.json({ error: 'no route' }, { status: 404 });
  });
  engine = await import('./engine.ts');
});

const analyze = (p: PageCapture) => engine.handle({ op: 'analyze', page: p }) as Promise<any>;
const recall = (p: PageCapture) => engine.handle({ op: 'recall', page: p }) as Promise<any>;
const save = (clientId: string) => engine.handle({ op: 'save', clientId }) as Promise<any>;
const WEB = { company_website: 'https://acme.com', candidates: [] };
/** The web search asked for by the panel; Claude's answer is WEB. */
const searchWeb = (id: string) => {
  apiReply = () => sse(JSON.stringify(WEB));
  return engine.handle({ op: 'web', id, vacancy: { company: 'Acme', title: 'PM', location: '', url: '', description: '' } }) as Promise<any>;
};
const saveSource = (id: string) => engine.handle({ op: 'source', id, result: { status: 'not_found', checkedAt: 'now' } });
const flushed = () => save('x'); // after everything sent in the background before it
// What a test leaves in the background must not reach the companion of the next one.
afterEach(async () => {
  up = false;
  await flushed().catch(() => {}); // one test breaks the memory
});
/** The log of problems, after what is being written to it. */
const problems = async () => (await import('./problems.ts')).listProblems();

describe('without the companion', () => {
  it("finds an analysis of a text selected in LinkedIn's feed by its own text, for the page it was applied on", async () => {
    const feed = 'https://www.linkedin.com/feed/';
    const { data } = await analyze(page(feed));
    const { description } = (await engine.handle({ op: 'vacancy', id: data.clientId })) as any;
    expect(await recall(page(feed, words('other')))).toBeNull();
    expect((await recall({ ...page(feed, words('other')), description })).sessionId).toBe(data.clientId);
  });

  it('analyses with the built-in rules, and finds the repeat by URL and by text', async () => {
    const { data } = await analyze(page('https://a.com/1'));
    expect(data.result.answers.q7_crypto.answer).toBe('yes');
    expect(apiCalls[0].system[0].text).toContain('<question_rules>');
    expect(apiCalls[0].stream).toBe(true);
    expect(await save(data.clientId)).toEqual({ offline: true });
    expect((await recall(page('https://a.com/1'))).sessionId).toBe(data.clientId);
    // The same address, another text: analysed, the titles tell (a collision of ids).
    expect(await recall(page('https://a.com/1', words('other')))).toBeNull();
    expect((await recall(page('https://b.com/9'))).cached).toBe(true);
    expect(await recall(page('https://b.com/9', words('other')))).toBeNull();
    expect(await engine.handle({ op: 'check', page: page('https://a.com/1') })).toEqual({ offline: true });
  });

  it('settles a collision of ids after the analysis: by the models\' titles; the old record gets its rule, the same role joins', async () => {
    const { DEFAULT_CONFIG } = await import('../../shared/default-config.ts');
    stored.userConfig = { ...DEFAULT_CONFIG, changedAt: '2026-01-01T00:00:00Z' };
    await analyze(page('https://p.com/jobs/123?src=7'));
    // The same address, another text: no repeat, it is analysed; the same role (the model's title) asks nothing.
    expect(await recall(page('https://p.com/jobs/123?src=8', words('other')))).toBeNull();
    apiCalls = [];
    await analyze(page('https://p.com/jobs/123?src=8', words('other')));
    expect(apiCalls).toHaveLength(1);
    expect(stored.userConfig.urlRules ?? []).toEqual([]);
    // Another role by the model's title: the model then reads the OLD record (its address and text), its id is in src.
    const replies = [
      sse(JSON.stringify({ ...ANSWER, vacancy: { ...ANSWER.vacancy, title: 'Data Engineer' } })),
      sse(JSON.stringify({ one_vacancy: true, where: 'param', param: 'src', part: 0, id: '8', why: 'w' })),
    ];
    apiReply = () => replies.shift()!;
    apiCalls = [];
    await analyze(page('https://p.com/jobs/123?src=9', words('third')));
    expect(apiCalls[1].messages[0].content).toEqual(expect.stringMatching(/https:\/\/p\.com\/jobs\/123\?src=[78]/)); // an old record's, not the new page's
    expect(stored.userConfig.urlRules[0]).toMatchObject({ host: 'p.com', kind: 'idParam', param: 'src', collision: {} });
  });

  it('makes the address a list when no rule tells the two apart', async () => {
    const { DEFAULT_CONFIG } = await import('../../shared/default-config.ts');
    stored.userConfig = { ...DEFAULT_CONFIG, changedAt: '2026-01-01T00:00:00Z' };
    await analyze(page('https://q.com/jobs/pm'));
    const replies = [
      sse(JSON.stringify({ ...ANSWER, vacancy: { ...ANSWER.vacancy, title: 'Data Engineer' } })),
      sse(JSON.stringify({ one_vacancy: true, where: 'whole_path', param: '', part: 0, id: 'jobs/pm', why: 'w' })),
    ];
    apiReply = () => replies.shift()!;
    await analyze(page('https://q.com/jobs/pm', words('other')));
    expect(stored.userConfig.urlRules[0]).toMatchObject({ host: 'q.com', pathIs: '/jobs/pm', kind: 'list' }); // the address joins nothing
    expect((await recall(page('https://q.com/jobs/pm'))).cached).toBe(true); // the same text still does
  });

  it("keeps two roles apart, never joined by the shared address, also when the user's own rule decides it", async () => {
    const { DEFAULT_CONFIG } = await import('../../shared/default-config.ts');
    const mine = { host: 'q.com', pathIs: '/jobs/pm', kind: 'job' as const };
    stored.userConfig = { ...DEFAULT_CONFIG, urlRules: [mine], changedAt: '2026-01-01T00:00:00Z' };
    await analyze(page('https://q.com/jobs/pm'));
    const replies = [
      sse(JSON.stringify({ ...ANSWER, vacancy: { ...ANSWER.vacancy, title: 'Data Engineer' } })),
      sse(JSON.stringify({ one_vacancy: true, where: 'whole_path', param: '', part: 0, id: 'jobs/pm', why: 'w' })),
    ];
    apiReply = () => replies.shift()!;
    const { data } = await analyze(page('https://q.com/jobs/pm', words('other')));
    expect(stored.userConfig.urlRules).toEqual([mine]); // the user's own rule is never replaced
    const store = await import('./store.ts');
    const item = (await store.listOutbox()).find((i) => i.clientId === data.clientId)!;
    expect(item.apart).toBeDefined(); // the companion saves it apart
    // It keeps its address; only matching ignores it: the old text is still found by it, the new one by its text alone.
    expect((await store.listVacancies()).find((r) => r.clientId === data.clientId)).toMatchObject({ address: 'https://q.com/jobs/pm', apart: true });
    expect((await recall(page('https://q.com/jobs/pm'))).sessionId).not.toBe(data.clientId);
    expect((await recall(page('https://q.com/jobs/pm', words('other')))).sessionId).toBe(data.clientId);
    // The panel is told, its decision bar not keeping marks by that address: the answer and a repeat of it.
    expect(data.apart).toBe('https://q.com/jobs/pm');
    expect((await recall(page('https://q.com/jobs/pm', words('other')))).apart).toBe('https://q.com/jobs/pm');
    expect((await recall(page('https://q.com/jobs/pm'))).apart).toBeUndefined();
    expect(await recall(page('https://q.com/jobs/pm', words('fourth')))).toBeNull();
  });

  it("answers a repeat found by its text on another vacancy's address with that address apart", async () => {
    await analyze(page('https://r.com/jobs/open-role'));
    await analyze(page('https://linkedin.com/jobs/view/77', words('other')));
    const r = await recall(page('https://r.com/jobs/open-role', words('other')));
    expect(r.cachedBy.sameUrl).toBe(false);
    expect(r.apart).toBe('https://r.com/jobs/open-role'); // no outcome, «Дубль» or folder by it
    expect((await recall(page('https://linkedin.com/jobs/view/77', words('other')))).apart).toBeUndefined();
  });

  it('finds for an original posting only what was made since its tab was opened, however similar the older one is', async () => {
    const text = words('alpha');
    await analyze(page('https://linkedin.com/jobs/view/5', text));
    await new Promise((r) => setTimeout(r, 5));
    const since = new Date().toISOString();
    const original = (t: string) => page('https://jobs.lever.co/acme/1', t);
    const find = () => engine.handle({ op: 'recall', page: original(text), since }) as Promise<any>;
    expect(await find()).toBeNull();
    const { data } = await analyze(original(`${words('short')} half of the page`));
    expect((await recall(original(text))).sessionId).not.toBe(data.sessionId);
    expect((await find()).sessionId).toBe(data.sessionId);
  });

  it('makes one call for the same page asked twice at once', async () => {
    const [a, b] = await Promise.all([analyze(page('https://a.com/1')), analyze(page('https://a.com/1'))]);
    expect(a.data.clientId).toBe(b.data.clientId);
    expect(apiCalls).toHaveLength(1);
  });

  it('never pays for a page without a description, and does not remember a failed analysis', async () => {
    expect((await analyze(page('https://a.com/1', 'About the job'))).error).toContain('About the job');
    expect(apiCalls).toHaveLength(0);
    apiReply = () => sse('not json');
    expect((await analyze(page('https://a.com/2'))).error).toBeTruthy();
    expect(await recall(page('https://a.com/2'))).toBeNull();
    up = true;
    await engine.handle({ op: 'save', clientId: 'x' });
    // Both are in the log, the paid one with the model's message.
    expect(handoffs.map((h) => [h.page.url, !!h.error, !!h.raw])).toEqual(expect.arrayContaining([['https://a.com/1', true, false], ['https://a.com/2', true, true]]));
  });

  it.each([
    ['a corrupt event', 'event: content_block_delta\ndata: SECRET text of the model\n\n', 'AnthropicError: not valid JSON'],
    ['an error event', 'event: error\ndata: SECRET text of the model\n\n', 'APIError: unknown error in the stream'],
    ['a known error event', 'event: error\ndata: {"type":"error","error":{"type":"overloaded_error","message":"SECRET"}}\n\n', 'APIError: overloaded_error'],
  ])('shows but never logs or prints the text in %s of the stream', async (_, event, logged) => {
    const printed: unknown[] = [];
    for (const f of ['log', 'info', 'warn', 'error', 'debug'] as const) vi.spyOn(console, f).mockImplementation((...a) => void printed.push(...a));
    apiReply = () => new Response(event, { headers: { 'content-type': 'text/event-stream' } });
    expect((await analyze(page('https://a.com/1'))).error).toContain('SECRET');
    // The chat has its own call.
    const store = await import('./store.ts');
    await store.putContexts([['S1', { system: 's', user: 'u', model: 'claude-haiku-5-5', report: 'r' }]]);
    await new Promise<void>((resolve) =>
      engine.serveChat({ postMessage: () => resolve(), onMessage: { addListener: (f) => void f({ build: '__JOBPANIC_CODE__', id: 'S1', question: 'Why?' }) } }),
    );
    vi.restoreAllMocks();
    expect((await problems()).filter((p) => ['analysis failed', 'chat'].includes(p.what)).map((p) => p.error)).toEqual([logged, logged]);
    expect(printed.length).toBeGreaterThan(0);
    expect(printed.map(String).join() + JSON.stringify(await problems())).not.toContain('SECRET');
  });

  it('leaves the call to the companion when the API refuses the browser', async () => {
    apiReply = () => Response.json({ type: 'error', error: { type: 'authentication_error', message: 'CORS' } }, { status: 401 });
    expect(await analyze(page('https://a.com/1'))).toEqual({ useCompanion: expect.stringContaining('CORS') });
    expect(await engine.handle({ op: 'web', id: 'x', vacancy: { company: '', title: '', location: '', url: '', description: '' } })).toEqual({ useCompanion: expect.stringContaining('CORS') });
    up = true;
    await save('x');
    expect(handoffs).toHaveLength(0);
  });
});

it('says when a paid answer could not be stored', async () => {
  vi.stubGlobal('indexedDB', { open: () => { throw new Error('disk full'); } });
  vi.spyOn(console, 'error').mockImplementation(() => {});
  expect(await analyze(page('https://a.com/1'))).toMatchObject({ data: { result: { vacancy: { title: 'PM' } } }, unsaved: true });
});

describe("a card of LinkedIn's job search, analysed ahead", () => {
  const url = 'https://www.linkedin.com/jobs/view/4490035415';
  const ahead = (p: PageCapture) => engine.handle({ op: 'ahead', page: p }) as Promise<any>;
  const listed = async () => ((await engine.handle({ op: 'dashboard', refresh: false })) as any).analyses.length;
  const inHistory = async () => ((await engine.handle({ op: 'history', refresh: false })) as any).rows.length;

  it('is paid for once, gives its score by address, and is listed only once the user opens it', async () => {
    apiReply = () => sse(JSON.stringify({ ...ANSWER, score: { value: 72, points: [], calculation: [] } }));
    expect(await ahead(page(url))).toEqual({ score: 72 });
    expect(await ahead(page(url))).toEqual({ score: 72 });
    expect(apiCalls).toHaveLength(1);
    expect(await engine.handle({ op: 'scores', urls: [url, `${url}6`] })).toEqual({ [url]: { score: 72 } });
    expect([await listed(), await inHistory()]).toEqual([0, 0]);
    expect((await recall(page('https://www.linkedin.com/jobs/search-results/?currentJobId=4490035415', words('beta')))).cached).toBe(true);
    expect([await listed(), await inHistory()]).toEqual([1, 1]);
    up = true;
    await flushed();
    expect(handoffs.map((h) => h.ahead)).toEqual([undefined]); // seen before it was sent: as any other
  });

  it('goes to the companion as made ahead while not opened', async () => {
    up = true;
    await ahead(page(url));
    await flushed();
    expect(handoffs.map((h) => h.ahead)).toEqual([true]);
    expect(await listed()).toBe(0);
  });

  it('is left to the companion without an API key', async () => {
    stored.settings = { ...stored.settings, provider: 'claude-cli' };
    expect(await ahead(page(url))).toEqual({ useCompanion: '' });
  });
});

describe('when the companion is back', () => {
  it('gets each queued analysis once; the repeat then has its session id, and still its clientId', async () => {
    const { data } = await analyze(page('https://a.com/1'));
    expect((await recall(page('https://a.com/1'))).clientId).toBe(data.clientId);
    up = true;
    const [r] = await Promise.all([save(data.clientId), save(data.clientId)]);
    expect(r.answer.sessionId).toBe('S-https://a.com/1');
    expect(handoffs).toHaveLength(1);
    expect(handoffs[0].clientId).toBe(data.clientId);
    expect(JSON.stringify(handoffs[0])).not.toContain('apiKey');
    expect(await recall(page('https://a.com/1'))).toMatchObject({ sessionId: 'S-https://a.com/1', clientId: data.clientId });
  });

  it('keeps the queue when an answer is unreadable or names no session', async () => {
    const { data } = await analyze(page('https://a.com/1'));
    up = true;
    const handoff = companion['/handoff']!;
    companion['/handoff'] = () => new Response('{"sessionId": "S');
    expect(await save(data.clientId)).toEqual({ offline: true });
    companion['/handoff'] = () => ({});
    expect(await save(data.clientId)).toEqual({ offline: true });
    companion['/history'] = () => new Response('<html>');
    expect(await engine.handle({ op: 'history', refresh: true })).toMatchObject({ link: 'offline', at: '', rows: [{ id: data.clientId }] });
    expect(await engine.handle({ op: 'status', id: data.clientId })).toEqual({ application: null, at: '', sent: [] });
    companion['/handoff'] = handoff;
    expect((await save(data.clientId)).answer.sessionId).toBe('S-https://a.com/1');
  });

  it('does not send an analysis before the one it names in sourceOf', async () => {
    const { data } = await analyze(page('https://a.com/1'));
    const original = ((await engine.handle({ op: 'analyze', page: page('https://b.com/2'), sourceOf: data.clientId })) as any).data;
    up = true;
    const handoff = companion['/handoff']!;
    let fail = true;
    companion['/handoff'] = (b) => (fail && b.item.clientId === data.clientId ? Response.json({ error: 'disk full' }, { status: 500 }) : handoff(b));
    expect(await save(original.clientId)).toEqual({ offline: true });
    expect(handoffs).toHaveLength(0);
    fail = false;
    expect((await save(original.clientId)).answer.sessionId).toBe('S-https://b.com/2');
    expect(handoffs.map((h) => h.clientId)).toEqual([data.clientId, original.clientId]);
  });

  it('keeps an analysis the companion could not save, and forgets one deleted from the log', async () => {
    const { data } = await analyze(page('https://a.com/1'));
    up = true;
    const ok = companion['/handoff'];
    delete companion['/handoff'];
    expect(await save(data.clientId)).toEqual({ offline: true });
    companion['/repeat'] = () => ({ missing: true });
    await engine.handle({ op: 'check', page: page('https://a.com/1') });
    expect(await recall(page('https://a.com/1'))).not.toBeNull();
    companion['/handoff'] = ok!;
    expect(await engine.handle({ op: 'check', page: page('https://a.com/1') })).toEqual({ missing: true });
    expect(await recall(page('https://a.com/1'))).toBeNull();
  });

  it('takes the rules, the configuration and the analyses, drops deleted ones, and ignores broken rules', async () => {
    up = true;
    const rules = { 'questions.md': 'Q2', 'ats-text.md': 'A2' };
    const { DEFAULT_CONFIG } = await import('../../shared/default-config.ts');
    const sent: unknown[] = [];
    companion['/config'] = (b) => (sent.push(b.config), { ...DEFAULT_CONFIG, fit: 'F2' });
    const data = { sessionId: 'S1', sessionPath: '', model: 'm', result: ANSWER, template: 'standard', warnings: [], report: 'r' };
    const entry = { id: 'S1', url: 'https://old.com/1', createdAt: '2026', description: words('old'), data };
    companion['/history'] = () => ({ rows: [], applications: [] });
    companion['/contexts'] = () => ({ contexts: {} });
    companion['/rules'] = () => rules;
    companion['/memory'] = ({ known }) => ({ ids: ['S1'], entries: known.includes('S1') ? [] : [entry], more: false });
    await engine.handle({ op: 'sync' });
    expect((await recall(page('https://old.com/1', words('old')))).sessionId).toBe('S1');
    companion['/rules'] = () => ({ ...rules, 'questions.md': '' });
    companion['/config'] = (b) => (sent.push(b.config), { broken: true });
    companion['/memory'] = () => ({ ids: [], entries: [], more: false });
    await engine.handle({ op: 'sync' });
    expect(await recall(page('https://old.com/1', words('old')))).toBeNull();
    await analyze(page('https://new.com/1'));
    expect(apiCalls[0].system[0].text).toContain('Q2');
    expect(apiCalls[0].system[0].text).toContain('<fit_rules>\nF2\n');
    // None before the first sync; then the copy kept, sent back.
    expect(sent[0]).toBeUndefined();
    expect((sent[1] as { fit: string }).fit).toBe('F2');
  });
});

describe('the search for the original posting', () => {
  it('waits for its analysis, is in its cost, and stays with the answer when that gets its session id', async () => {
    const { data } = await analyze(page('https://a.com/1'));
    const cost = async () => ((await engine.handle({ op: 'history', refresh: false })) as any).rows[0].costUsd;
    const before = await cost();
    const web = await searchWeb(data.clientId); // the panel may be closed right after
    expect(await cost()).toBeCloseTo(before + web.costUsd, 9);
    await saveSource(data.clientId);
    up = true;
    const handoff = companion['/handoff']!;
    companion['/handoff'] = () => Response.json({ error: 'disk full' }, { status: 500 });
    await flushed();
    expect(searches).toHaveLength(0);
    // Saved there, but the answer is lost; sent again, it is answered without a source.
    companion['/handoff'] = (b) => (handoff(b), new Response(''));
    await flushed();
    companion['/handoff'] = handoff;
    expect((await save(data.clientId)).answer).toMatchObject({ sessionId: 'S-https://a.com/1', source: { status: 'not_found' } });
    expect(handoffs).toHaveLength(2);
    expect(handoffs[1]).not.toHaveProperty('web');
    expect(searches).toEqual([{ id: data.clientId, source: { status: 'not_found', checkedAt: 'now' }, web }]);
    expect((await recall(page('https://a.com/1'))).source.status).toBe('not_found');
    await flushed();
    expect(searches).toHaveLength(1);
  });

  it('sends the paid web search at once, the result later, and pays once', async () => {
    const { data } = await analyze(page('https://a.com/1'));
    up = true;
    await save(data.clientId);
    const web = await searchWeb(data.clientId);
    await flushed();
    expect(searches).toEqual([{ id: data.clientId, source: undefined, web }]);
    expect(web.raw.model).toBe('claude-haiku-5-5');
    // The panel was closed before the end and starts the search again.
    expect(await searchWeb('S-https://a.com/1')).toEqual(web);
    expect(apiCalls).toHaveLength(2);
    await saveSource('S-https://a.com/1');
    await flushed();
    expect(searches[1]).toEqual({ id: data.clientId, source: { status: 'not_found', checkedAt: 'now' }, web: undefined });
  });

  it('pays once for two searches at the same time, by the clientId and the session id', async () => {
    const { data } = await analyze(page('https://a.com/1'));
    up = true;
    await save(data.clientId);
    const [a, b] = await Promise.all([searchWeb(data.clientId), searchWeb('S-https://a.com/1')]);
    expect(b).toEqual(a);
    expect(apiCalls).toHaveLength(2); // with the analysis
    // Not in the browser's memory: still one call. A failed one is tried again.
    apiReply = () => Response.json({}, { status: 400 });
    const failing = () => engine.handle({ op: 'web', id: 'S9', vacancy: { company: '', title: '', location: '', url: '', description: '' } });
    expect((await Promise.allSettled([failing(), failing()])).map((r) => r.status)).toEqual(['rejected', 'rejected']);
    expect(apiCalls).toHaveLength(3);
    await failing().catch(() => {});
    expect(apiCalls).toHaveLength(4);
  });

  it('keeps a result the companion did not get after it had the analysis', async () => {
    const { data } = await analyze(page('https://a.com/1'));
    up = true;
    await save(data.clientId);
    up = false;
    await saveSource(data.clientId);
    up = true;
    await flushed();
    expect(searches).toMatchObject([{ id: data.clientId, source: { status: 'not_found' } }]);
  });

  it('keeps a part that came while the one before was being sent', async () => {
    up = true;
    let release = () => {};
    const sending = new Promise<void>((started) => {
      companion['/sessions/S1/source'] = (b) => {
        searches.push(b);
        if (searches.length > 1) return { ok: true };
        started();
        // The body stays open until the next part has come.
        return new Response(new ReadableStream({ start: (c) => void (release = () => (c.enqueue(new TextEncoder().encode('{"ok":true}')), c.close())) }));
      };
    });
    await searchWeb('S1');
    await sending;
    const saved = saveSource('S1');
    await vi.waitFor(async () => expect((await (await import('./store.ts')).listSearches())[0]!.parts.source).toBeTruthy());
    release();
    await saved;
    await flushed();
    expect(searches.map((b) => [!!b.result, !!b.web])).toEqual([[false, true], [true, true]]);
    expect(await (await import('./store.ts')).listSearches()).toEqual([]);
  });
});

it('keeps the big reads in memory only while nothing changed them', async () => {
  const store = await import('./store.ts');
  const entry = (id: string) => ({ id, clientId: id, url: '', createdAt: '2026-01-01', description: 'x', data: { sessionId: id } }) as never;
  await store.remember([entry('K1')]);
  const first = await store.listVacancies();
  expect(await store.listVacancies()).toBe(first);
  await store.remember([entry('K2')]);
  expect((await store.listVacancies()).map((v) => v.id)).toEqual(expect.arrayContaining(['K1', 'K2']));
  await store.forget(['K1']);
  expect((await store.listVacancies()).some((v) => v.id === 'K1')).toBe(false);
  await store.putHistory({ rows: [], applications: [] });
  await store.putApplications([{ folder: 'f', sessionIds: ['K2'], urls: [], status: 'ready' } as never]);
  expect((await store.getHistory())!.applications).toHaveLength(1);
});

describe('history and marks', () => {
  const app = { folder: 'C:\\F', createdAt: '2026', cvFile: 'cv.docx', sessionIds: ['S1', 'S2'], status: 'ready', readyAt: '2026-01-01T00:00:00.000Z' };
  const row = (id: string, createdAt: string, application: string | null) => ({ id, createdAt, application, url: '', title: id, company: '', status: 'ok', applicationStatus: application && 'ready', interviewAt: null, costUsd: 1, applicationCostUsd: 2 });
  const history = (refresh: boolean) => engine.handle({ op: 'history', refresh }) as Promise<any>;
  const mark = (id: string, kind: 'applied' | 'interview', value: boolean, at = new Date().toISOString()) => engine.handle({ op: 'mark', mark: { id, kind, value, at } }) as Promise<any>;
  beforeEach(() => {
    companion['/history'] = () => ({ rows: [row('S1', '2026-01-01', 'F'), row('S2', '2026-01-02', 'F'), row('S3', '2026-01-03', null)], applications: [app] });
  });

  it('shows the queued analyses and the waiting marks over the last known list', async () => {
    up = true;
    expect((await history(true)).link).toBe('ok');
    up = false;
    const { data } = await analyze(page('https://a.com/1'));
    expect((await mark('S1', 'applied', true)).status).toBe('applied');
    await mark('S3', 'applied', true);
    const h = await history(true);
    expect(h).toMatchObject({ link: 'offline', waiting: 2 });
    expect(h.rows[0]).toMatchObject({ id: data.clientId, queued: true, status: 'ok', company: 'Acme' });
    const st = Object.fromEntries(h.rows.map((r: any) => [r.id, r.applicationStatus]));
    expect(st).toMatchObject({ S1: 'applied', S2: 'applied', S3: 'applied' });
    expect(((await engine.handle({ op: 'status', id: 'S2' })) as any).application.status).toBe('applied');
    // Taken back: as it was before.
    expect((await mark('S1', 'applied', false, new Date(Date.now() + 5).toISOString())).status).toBe('ready');
    expect((await history(false)).link).toBe('waiting');
  });

  it('names the other applications sent to the company: in the last list, and only marked as sent', async () => {
    const sent = { ...app, status: 'applied', company: 'ACME Ltd.', title: 'Sent', appliedAt: '2026-01-05T00:00:00.000Z' };
    companion['/history'] = () => ({ rows: [], applications: [
      { ...sent, sessionIds: ['S1'] },
      { ...sent, sessionIds: ['S2'], folder: 'C:\\G', title: 'Ready', status: 'ready', appliedAt: undefined },
      { ...sent, sessionIds: ['S3'], folder: 'C:\\H', company: 'Other' },
    ] });
    up = true;
    await history(true);
    up = false;
    const first = (await analyze(page('https://a.com/1'))).data.clientId;
    const second = (await analyze(page('https://a.com/2', words('beta')))).data.clientId;
    const titles = async (id: string) => ((await engine.handle({ op: 'status', id })) as any).sent.map((a: any) => a.title);
    expect(await titles(second)).toEqual(['Sent']);
    await mark(first, 'applied', true);
    expect(await titles(second)).toEqual(['PM', 'Sent']);
    expect(await titles(first)).toEqual(['Sent']); // never itself
    await mark('S2', 'applied', true, '2026-01-06T00:00:00.000Z');
    expect(await titles(first)).toEqual(['Ready', 'Sent']);
    await mark('S1', 'applied', false);
    expect(await titles(first)).toEqual(['Ready']);
  });

  it('gives the saved analysis the application of the mark made while it waited', async () => {
    const id = (await analyze(page('https://a.com/1'))).data.clientId;
    await mark(id, 'applied', true);
    companion['/marks'] = ({ marks }) => ({ settled: marks, applications: [{ ...app, sessionIds: ['S-https://a.com/1'], status: 'applied' }] });
    await flushed();
    up = true;
    expect(await save(id)).toMatchObject({ answer: { cached: false, previous: { application: { status: 'applied', folder: 'C:\\F' } } } });
  });

  it('always shows a sent application of a vacancy analysed again: in the status, or in the list', async () => {
    up = true;
    const first = (await analyze(page('https://a.com/1'))).data.clientId;
    await save(first);
    companion['/history'] = () => ({ rows: [], applications: [{ ...app, sessionIds: ['S-https://a.com/1'], status: 'applied', company: 'Acme', title: 'Saved', appliedAt: '2026-01-05T00:00:00.000Z' }] });
    await history(true);
    up = false;
    const again = (await analyze(page('https://a.com/1', words('changed')))).data.clientId;
    expect(await engine.handle({ op: 'status', id: first })).toMatchObject({ application: { status: 'applied' }, sent: [] });
    expect(await engine.handle({ op: 'status', id: again })).toMatchObject({ application: null, sent: [{ title: 'Saved' }] });
  });

  it('gives the page of a vacancy its analysis and application, with the date of its status', async () => {
    const id = (await analyze(page('https://a.com/1'))).data.clientId;
    delete companion['/handoff'];
    companion['/history'] = () => ({ rows: [], applications: [{ ...app, sessionIds: [id], status: 'applied' }] });
    up = true;
    await history(true);
    up = false;
    const show = (x: string) => engine.handle({ op: 'vacancy', id: x });
    expect(await show(id)).toMatchObject({
      title: 'PM', company: 'Acme', analyses: [{ id, report: expect.stringContaining('PM | Acme') }], application: { status: 'applied', folder: 'C:\\F' }, statusAt: expect.stringMatching(/^20/),
    });
    expect(await show('gone')).toBeNull();
  });

  it('sends the sent marks before the next analysis, whose answer names the applications sent', async () => {
    const first = (await analyze(page('https://a.com/1'))).data.clientId;
    await mark(first, 'applied', true);
    const second = (await analyze(page('https://a.com/2', words('beta')))).data.clientId;
    await mark(first, 'interview', true);
    const calls: string[] = [];
    const handoff = companion['/handoff']!;
    companion['/handoff'] = (b) => (calls.push(b.item.page.url), handoff(b));
    companion['/marks'] = ({ marks }) => (calls.push(marks.map((m: any) => m.kind).join()), { settled: marks, applications: [] });
    up = true;
    await save(second);
    expect(calls).toEqual(['https://a.com/1', 'applied', 'https://a.com/2', 'interview']);
  });

  it('gives the dashboard every application and analysis, with the waiting marks, and the page of one added by hand', async () => {
    const dashboard = (refresh: boolean) => engine.handle({ op: 'dashboard', refresh }) as Promise<any>;
    const { data } = await analyze(page('https://a.com/1'));
    const manual = { ...app, folder: 'M', company: 'By hand', sessionIds: ['manual-1'], manual: 'manual-1', urls: ['https://m.com/1'], notes: [{ id: 'n', at: '2026-01-01', text: 'hi' }] };
    up = true;
    companion['/rules'] = () => ({});
    companion['/memory'] = () => ({ ids: [], entries: [], more: false });
    companion['/contexts'] = () => ({ contexts: {} });
    companion['/history'] = () => ({ rows: [], applications: [manual], notes: { S9: [] } });
    delete companion['/handoff']; // it stays in the queue
    expect(await dashboard(true)).toMatchObject({ link: 'ok', notes: { S9: [] }, applications: [manual], analyses: [{ id: data.clientId, url: 'https://a.com/1', template: 'standard' }] });
    up = false;
    await engine.handle({ op: 'mark', mark: { id: 'manual-1', kind: 'rejected', value: true, at: '2027-01-01T00:00:00.000Z' } });
    await engine.handle({ op: 'mark', mark: { id: data.clientId, kind: 'applied', value: true, at: '2027-01-01T00:00:00.000Z' } });
    expect(await dashboard(true)).toMatchObject({ link: 'offline', waiting: 2, applications: [{ folder: 'M', rejectedAt: '2027-01-01T00:00:00.000Z' }, { folder: '', sessionIds: [data.clientId], status: 'applied' }] });
    expect(await engine.handle({ op: 'vacancy', id: 'manual-1' })).toMatchObject({ company: 'By hand', url: 'https://m.com/1', analyses: [], notes: [{ text: 'hi' }] });
    expect(await engine.handle({ op: 'vacancy', id: 'unknown' })).toBeNull();
  });

  it('sends a page only what changed since it asked, and tells the pages of a change', async () => {
    const dashboard = (have?: unknown, refresh = false) => engine.handle({ op: 'dashboard', refresh, have } as any) as Promise<any>;
    const { data } = await analyze(page('https://a.com/1'));
    const first = await dashboard();
    expect(first.analyses).toHaveLength(1);
    expect(await dashboard(first.rev)).toEqual({ rev: first.rev, link: 'waiting' });
    // A mark: the applications, not the analyses again.
    const told = stored.dataChanged;
    await engine.handle({ op: 'mark', mark: { id: data.clientId, kind: 'applied', value: true, at: '2027-01-01T00:00:00.000Z' } });
    expect(stored.dataChanged).not.toBe(told);
    const marked = await dashboard(first.rev);
    expect(marked).toMatchObject({ waiting: 1, applications: [{ status: 'applied' }] });
    expect(marked).not.toHaveProperty('analyses');
    // Another analysis: both.
    await analyze(page('https://a.com/2', words('beta')));
    expect((await dashboard(marked.rev)).analyses).toHaveLength(2);
    // The same history again: nothing changed but its time.
    up = true;
    companion['/history'] = () => ({ rows: [], applications: [], notes: {} });
    companion['/marks'] = ({ marks }) => ({ settled: marks, applications: [] });
    await history(true);
    const synced = await dashboard();
    await history(true);
    const again = await dashboard(synced.rev);
    expect(again).not.toHaveProperty('applications');
    expect(again.at).not.toBe('');
  });

  it('knows what the companion has just changed, by a waiting mark or a direct click, without a new history', async () => {
    up = true;
    await history(true);
    up = false;
    const id = (await analyze(page('https://a.com/1'))).data.clientId;
    const sent = { ...app, folder: 'C:\\G', sessionIds: ['S3'], status: 'applied', company: 'Acme', title: 'Marked', appliedAt: '2026-01-05T00:00:00.000Z' };
    await mark('S3', 'applied', true);
    await flushed();
    companion['/marks'] = ({ marks }) => ({ settled: marks, applications: [sent] });
    delete companion['/history'];
    up = true;
    await flushed();
    up = false;
    const titles = async () => ((await engine.handle({ op: 'status', id })) as any).sent.map((a: any) => a.title);
    expect(await titles()).toEqual(['Marked']);
    const h = await history(false);
    expect([h.waiting, h.rows.find((r: any) => r.id === 'S3').applicationStatus]).toEqual([0, 'applied']);
    await engine.handle({ op: 'application', application: { ...app, status: 'applied', company: 'Acme', title: 'Clicked', appliedAt: '2026-01-06T00:00:00.000Z' } as any });
    expect(await titles()).toEqual(['Clicked', 'Marked']);
  });

  it('tries failing marks once before the analyses, which do not wait for them', async () => {
    const first = (await analyze(page('https://a.com/1'))).data.clientId;
    await mark(first, 'applied', true);
    for (const n of [2, 3, 4]) await analyze(page(`https://a.com/${n}`, words(`w${n}`)));
    let tries = 0;
    companion['/marks'] = () => (tries++, new Response('<html>'));
    up = true;
    await flushed();
    expect([handoffs.length, tries]).toEqual([4, 2]); // and once after them, as always
  });

  it('shows no status without an application unless "Application sent" will make one', async () => {
    up = true;
    await history(true);
    up = false;
    const s3 = async () => (await history(false)).rows.find((r: any) => r.id === 'S3');
    const status = async () => ((await engine.handle({ op: 'status', id: 'S3' })) as any).application;
    const at = (n: number) => new Date(Date.now() + n).toISOString();
    expect(await mark('S3', 'interview', true)).toBeNull();
    expect(await s3()).toMatchObject({ application: null, applicationStatus: null, interviewAt: null });
    expect((await mark('S3', 'applied', true, at(1))).sessionIds).toEqual(['S3']);
    expect(await s3()).toMatchObject({ applicationStatus: 'applied', interviewAt: expect.any(String) });
    expect(await mark('S3', 'applied', false, at(2))).toBeNull();
    expect(await status()).toBeNull();
    expect(await s3()).toMatchObject({ application: null, applicationStatus: null, interviewAt: null });
  });

  it('counts the marks of a vacancy together, whatever id each waits under', async () => {
    // Analysed here and since then saved as S3; S1 is another analysis of F's vacancy.
    const client = { S1: 'client-1', S3: 'client-3' } as Record<string, string>;
    const { remember } = await import('./store.ts');
    await remember(['S1', 'S2', 'S3'].map((id) => ({ id, clientId: client[id], url: '', createdAt: '2026', description: '', data: {} as any })));
    const list = companion['/history']!;
    companion['/history'] = () => {
      const h = list({}) as any;
      return { ...h, rows: h.rows.map((r: any) => ({ ...r, clientId: client[r.id] })) };
    };
    up = true;
    await history(true);
    up = false;
    await mark('client-3', 'applied', true, '2026-02-01T00:00:00.000Z');
    expect((await mark('S3', 'interview', true, '2026-02-02T00:00:00.000Z')).interviewAt).toBe('2026-02-02T00:00:00.000Z');
    await mark('client-1', 'applied', true, '2026-02-03T00:00:00.000Z');
    const rows = (await history(false)).rows;
    expect(rows.find((r: any) => r.id === 'S3')).toMatchObject({ applicationStatus: 'applied', interviewAt: '2026-02-02T00:00:00.000Z', applicationCostUsd: 1 });
    expect(rows.find((r: any) => r.id === 'S2')).toMatchObject({ application: 'F', applicationStatus: 'applied', interviewAt: null });
    for (const id of ['S3', 'client-3']) expect(((await engine.handle({ op: 'status', id })) as any).application).toMatchObject({ status: 'applied', interviewAt: '2026-02-02T00:00:00.000Z' });
    expect(((await engine.handle({ op: 'status', id: 'S2' })) as any).application.status).toBe('applied');
  });

  it('sends a mark only after its analysis, and keeps one clicked again meanwhile', async () => {
    const { data } = await analyze(page('https://a.com/1'));
    await mark(data.clientId, 'applied', true, '2026-01-01T00:00:00.000Z');
    up = true;
    const handoff = companion['/handoff']!;
    delete companion['/handoff'];
    const sent: any[] = [];
    let during = async () => {};
    companion['/marks'] = ({ marks }) => (sent.push(marks), { settled: marks, applications: [] });
    await save('x');
    expect(sent).toHaveLength(0);
    companion['/handoff'] = handoff;
    companion['/marks'] = ({ marks }) => {
      sent.push(marks);
      during = () => mark(data.clientId, 'applied', false, '2026-01-02T00:00:00.000Z');
      return { settled: [], applications: [] };
    };
    await save('x');
    expect(sent[0][0]).toMatchObject({ id: data.clientId, value: true });
    expect((await history(false)).waiting).toBe(1); // not settled: kept
    await during();
    companion['/marks'] = ({ marks }) => ({ settled: marks.map((m: any) => ({ ...m, at: '2026-01-01T00:00:00.000Z' })), applications: [] });
    await save('x');
    expect((await history(false)).waiting).toBe(1); // the newer click was not the one sent
  });
});

describe('forms', () => {
  const form = (answer: string, pages = {}, owner?: { id: string; company: string; title: string }) => ({
    record: {
      id: 'form-0001', startedAt: '2026-12-01T10:00:00Z', updatedAt: '2026-12-01T10:00:00Z', url: 'https://www.acme.com/SECRET', pageTitle: '',
      fields: [{ key: 'k', section: '', question: 'Salary', type: 'text', required: false, answer, byUser: true, attrs: {} }],
    },
    pages,
    owner,
  });
  const put = (...a: Parameters<typeof form>) => engine.handle({ op: 'form', form: form(...a) });

  it('wait for the companion and for their analysis, as one with every page and the last answers', async () => {
    const { data } = await analyze(page('https://a.com/1'));
    const owner = { id: data.clientId, company: 'Acme', title: 'PM' };
    await put('1', { 1: 'one' });
    await put('2', { 2: 'two' }, owner);
    await put('3');
    const sent: any[] = [];
    companion['/forms'] = (b) => ({ ok: sent.push(b.form) });
    const handoff = companion['/handoff']!;
    companion['/handoff'] = () => Response.json({ error: 'disk full' }, { status: 500 });
    up = true;
    await flushed();
    expect(sent).toHaveLength(0);
    companion['/handoff'] = handoff;
    await flushed();
    await flushed();
    expect(sent).toEqual([form('3', { 1: 'one', 2: 'two' }, owner)]);
  });

  it('are sent at once, keep a change made meanwhile, and log no more than their site', async () => {
    up = true;
    companion['/forms'] = () => Response.json({ error: 'no' }, { status: 500 });
    await put('1');
    await flushed();
    expect(await problems()).toMatchObject([{ what: 'form not saved by the companion', site: 'acme.com', status: 500 }]);
    expect(JSON.stringify(await problems())).not.toContain('SECRET');
    const sent: string[] = [];
    let next: Promise<unknown> | undefined;
    companion['/forms'] = async ({ form: f }) => {
      sent.push(f.record.fields[0].answer);
      await (next ??= put('2'));
      return { ok: true };
    };
    await flushed();
    await flushed();
    expect(sent).toEqual(['1', '2']);
  });
});

describe('chat', () => {
  const thinking = { type: 'thinking', thinking: '', signature: 'sig' };
  const context = { system: 'SYS', user: 'VACANCY', model: 'claude-haiku-5-5', effort: 'low', report: 'REPORT', answer: [thinking, { type: 'text', text: '{}', parsed_output: null }] };
  const entry: any = { id: 'S1', url: 'https://old.com/1', createdAt: '2026', description: words('old'), data: { sessionId: 'S1', sessionPath: '', model: 'm', result: ANSWER, template: 'standard', warnings: [], report: 'r' } };
  const state = (id: string) => engine.handle({ op: 'chat', id }) as Promise<any>;
  /** Asks as the chat page does; resolves with the last message. */
  const ask = (id: string, question: string, got: any[] = [], build = '__JOBPANIC_CODE__') =>
    new Promise<any>((resolve) => {
      let send: (m: any) => void = () => {};
      engine.serveChat({
        postMessage: (m) => {
          got.push(m);
          if (!('delta' in m)) resolve(m);
        },
        onMessage: { addListener: (f) => (send = f) },
      });
      send({ build, id, question });
    });
  const sync = async (ctx: any) => {
    up = true;
    companion['/rules'] = () => ({});
    companion['/memory'] = () => ({ ids: ['S1'], entries: [entry], more: false });
    companion['/history'] = () => ({ rows: [], applications: [] });
    companion['/contexts'] = ({ ids }) => ({ contexts: Object.fromEntries(ids.map((i: string) => [i, ctx])) });
    await engine.handle({ op: 'sync' });
    up = false;
  };

  it('goes on from the analysis made here, sending every earlier message unchanged, also after it got a session id', async () => {
    const { data } = await analyze(page('https://a.com/1'));
    apiReply = () => sse('Because.');
    const got: any[] = [];
    expect((await ask(data.clientId, 'Why?', got)).turn.text).toBe('Because.');
    expect(got[0]).toEqual({ delta: 'Because.' });
    const [first, q1] = apiCalls;
    expect(q1.system[0].text).toBe(first.system[0].text);
    expect(q1.messages[0]).toEqual(first.messages[0]);
    expect(q1.messages[1]).toEqual({ role: 'assistant', content: [{ type: 'text', text: JSON.stringify(ANSWER) }] });
    expect(q1.output_config).toEqual({ effort: 'low' });
    up = true;
    const chats: any[] = [];
    companion['/chat'] = (b) => (chats.push(b), { ok: true });
    await save(data.clientId);
    await save(data.clientId);
    expect(chats).toHaveLength(1); // saved once
    expect(chats[0]).toMatchObject({ id: data.clientId, turns: [{ question: 'Why?', text: 'Because.' }] });
    await ask('S-https://a.com/1', 'And then?');
    expect(apiCalls[2].messages.slice(0, 3)).toEqual(q1.messages);
    expect((await state(data.clientId)).turns).toHaveLength(2);
  });

  it('sends the thinking back as received; refused, goes on without it for good', async () => {
    await sync(context);
    apiReply = () => sse('ok');
    await ask('S1', 'one');
    expect(apiCalls[0].messages[1].content).toEqual([thinking, { type: 'text', text: '{}' }]);
    apiReply = () => (JSON.stringify(apiCalls.at(-1)).includes('"thinking"') ? Response.json({ type: 'error', error: { type: 'invalid_request_error', message: 'thinking' } }, { status: 400 }) : sse('ok'));
    expect((await ask('S1', 'two')).turn.text).toBe('ok');
    const calls = apiCalls.length;
    await ask('S1', 'three');
    expect(apiCalls.length).toBe(calls + 1);
  });

  it('reports the first error when the thinking was not the reason, and tries with it again', async () => {
    await sync(context);
    apiReply = () => Response.json({ type: 'error', error: { type: 'invalid_request_error', message: 'credit balance too low' } }, { status: 400 });
    expect((await ask('S1', 'one')).error).toContain('credit balance');
    expect((await state('S1')).turns).toHaveLength(0);
    apiReply = () => sse('ok');
    await ask('S1', 'one');
    expect(JSON.stringify(apiCalls.at(-1))).toContain('"signature":"sig"');
  });

  it('starts from the report for claude -p, and says when there is nothing to chat about', async () => {
    await sync({ ...context, answer: undefined });
    apiReply = () => sse('ok');
    expect((await state('S1')).continues).toBe(false);
    await ask('S1', 'one');
    await ask('S1', 'two');
    const [q1, q2] = apiCalls;
    expect(q1.messages).toHaveLength(1);
    expect(JSON.stringify(q1.messages[0])).toContain('REPORT');
    expect(q2.messages[0]).toEqual(q1.messages[0]);
    expect((await ask('unknown', 'one')).error).toBeTruthy();
  });

  it('asks the companion about an analysis it does not have yet, under the id that will not change', async () => {
    expect(await state('S1')).toMatchObject({ ready: false, offline: true });
    entry.clientId = 'client-1';
    await sync(context);
    companion['/memory'] = () => ({ ids: [], entries: [], more: false });
    up = true;
    await engine.handle({ op: 'sync' }); // as if deleted: not in the browser any more
    expect(await state('S1')).toMatchObject({ ready: false, offline: false });
    companion['/memory'] = () => ({ ids: ['S1'], entries: [entry], more: false });
    expect(await state('S1')).toMatchObject({ ready: true, offline: false });
    apiReply = () => sse('ok');
    await ask('S1', 'one');
    expect((await state('client-1')).turns).toHaveLength(1);
    delete entry.clientId;
  });

  it("shows the turns in the browser although the companion's sync fails", async () => {
    await sync(context);
    apiReply = () => sse('ok');
    await ask('S1', 'one');
    const store = await import('./store.ts');
    companion['/rules'] = () => Response.json({ error: 'broken' }, { status: 500 });
    companion['/contexts'] = companion['/rules'];
    up = true;
    await store.putContexts([['S1', null]]); // only the context is missing
    expect(await state('S1')).toMatchObject({ ready: false, offline: false, error: 'broken', turns: [{ question: 'one' }] });
    await store.forget(['S1']); // the whole analysis is
    expect(await state('S1')).toMatchObject({ ready: false, offline: false, error: 'broken', turns: [{ question: 'one' }] });
    expect((await problems()).filter((p) => p.what.startsWith('chat:')).map((p) => [p.error, p.status, p.sessionId])).toEqual([
      ["the companion's error: /contexts", 500, 'S1'],
      ["the companion's error: /rules", 500, 'S1'],
    ]);
  });

  it('answers one question of a chat at a time, and refuses another build', async () => {
    await sync(context);
    apiReply = () => sse('ok');
    const [a, b] = await Promise.all([ask('S1', 'one'), ask('S1', 'two')]);
    expect([a, b].filter((m) => 'turn' in m)).toHaveLength(1);
    expect((await state('S1')).turns).toHaveLength(1);
    const calls = apiCalls.length;
    expect(await ask('S1', 'three', [], 'another')).toEqual({ old: true, build: '__JOBPANIC_CODE__' });
    expect(apiCalls).toHaveLength(calls);
  });

  it('gives the reason of the last step, not of one before it', async () => {
    await sync(null);
    const store = await import('./store.ts');
    await store.forget(['S1']);
    companion['/history'] = () => Response.json({ error: 'broken' }, { status: 500 }); // after /memory has given the row
    up = true;
    const s = await state('S1');
    expect(s).toMatchObject({ title: 'PM', ready: false, offline: false });
    expect(s.error).toBeUndefined();
  });
});

it('logs an answer that came too late or cannot be read, but not when the companion is off or for the log itself', async () => {
  const refresh = () => engine.handle({ op: 'history', refresh: true });
  expect(await refresh()).toMatchObject({ link: 'offline' });
  expect(await problems()).toEqual([]);
  up = true;
  companion['/history'] = () => new Response('SECRET');
  companion['/problems'] = companion['/history'];
  expect(await refresh()).toMatchObject({ link: 'offline' });
  companion['/history'] = () => {
    throw new DOMException('signal timed out', 'TimeoutError');
  };
  companion['/problems'] = companion['/history'];
  expect(await refresh()).toMatchObject({ link: 'offline' });
  await engine.handle({ op: 'problems' });
  expect((await problems()).map((p) => [p.error, p.expected, p.count])).toEqual([['/history: unreadable (SyntaxError)', false, 1], ['/history: not in time', false, 1]]);
});

it('takes only the analysis and the site of a request for the log', () => {
  const p = page('https://www.acme.com/SECRET', 'SECRET');
  const vacancy = { company: 'SECRET', title: '', location: '', url: '', description: '' };
  expect(engine.aboutRequest({ op: 'analyze', page: p, sourceOf: 'S0' })).toEqual({ site: 'acme.com' });
  expect(engine.aboutRequest({ op: 'web', id: 'S1', vacancy })).toEqual({ sessionId: 'S1' });
  expect(engine.aboutRequest({ op: 'save', clientId: 'C1' })).toEqual({ sessionId: 'C1' });
  expect(engine.aboutRequest({ op: 'mark', mark: { id: 'S2', kind: 'applied', value: true, at: '' } })).toEqual({ sessionId: 'S2' });
  expect(engine.aboutRequest({ op: 'boards', company: 'SECRET', title: 'SECRET' })).toEqual({});
  const record = { id: 'f', startedAt: '', updatedAt: '', url: 'https://www.acme.com/SECRET', pageTitle: 'SECRET', fields: [] };
  expect(engine.aboutRequest({ op: 'form', form: { record, pages: {}, owner: { id: 'S3', company: 'SECRET', title: '' } } })).toEqual({ sessionId: 'S3', site: 'acme.com' });
  expect(engine.aboutRequest({ op: 'sync' })).toEqual({});
});

it.each([1, 2, 3, 4])('keeps what version %i of the memory had', async (version) => {
  const entry = { id: 'S1', url: 'https://old.com/1', createdAt: '2026', description: words('old') };
  const web = { candidates: [], companyWebsite: '', costUsd: 1, raw: {} };
  await new Promise<void>((resolve) => {
    const r = indexedDB.open('jobpanic', version);
    r.onupgradeneeded = () => {
      const make = (name: string, keyPath?: string | string[]) => r.result.createObjectStore(name, keyPath ? { keyPath } : undefined);
      make('vacancies', 'id').put(entry);
      make('answers').put({ sessionId: 'S1', result: ANSWER }, 'S1');
      const outbox = make('outbox', 'clientId');
      make('kv');
      outbox.put({ clientId: 'client-1', at: '2026', error: 'x', model: 'm', page: page('https://a.com/1') });
      if (version < 2) return;
      outbox.put({ clientId: 'client-2', at: '2026', error: 'x', model: 'm', page: page('https://a.com/2'), ...(version === 2 && { web }) });
      if (version > 2) make('searches', 'id').put({ id: 'client-2', rev: 'r', parts: { web } });
      if (version > 3) make('forms', 'id');
      make('contexts').put({ system: 'SYS', report: 'r' }, 'S1');
      make('chats', 'id').put({ id: 'S1', turns: [{ question: 'Why?' }], saved: 1 });
      make('marks', ['id', 'kind']).put({ id: 'S1', kind: 'applied', value: true, at: '2026-01-01T00:00:00.000Z' });
    };
    r.onsuccess = () => (r.result.close(), resolve());
  });
  expect((await recall(page('https://old.com/1', words('old')))).sessionId).toBe('S1');
  const h = (await engine.handle({ op: 'history', refresh: false })) as any;
  expect(h).toMatchObject({ waiting: version < 2 ? 0 : 1 });
  expect(h.rows).toHaveLength(Math.min(version, 2));
  up = true;
  await flushed();
  expect(handoffs).toHaveLength(Math.min(version, 2));
  // Version 2 had the search in the queued analysis.
  expect(searches).toEqual(version > 1 ? [{ id: 'client-2', source: undefined, web }] : []);
  if (version > 1) expect(await engine.handle({ op: 'chat', id: 'S1' })).toMatchObject({ ready: true, turns: [{ question: 'Why?' }] });
});

describe('forms prepared ahead', () => {
  const FIELDS = [
    { key: 'Apply | Email | email', section: 'Apply', question: 'Email', type: 'email', required: true, answer: '', attrs: {} },
    { key: 'Apply | Do you need sponsorship? | radio', section: 'Apply', question: 'Do you need sponsorship?', type: 'radio', required: true, options: ['Yes', 'No'], answer: '', attrs: {} },
    { key: 'Apply | Resume | file', section: 'Apply', question: 'Resume', type: 'file', required: true, answer: [], attrs: {} },
  ];
  const FORM = {
    answers: [
      { key: 'Apply | Email | email', answer: 'me@example.com', choices: [], confidence: 'sure', why: 'facts' },
      { key: 'Apply | Do you need sponsorship? | radio', answer: 'no', choices: [], confidence: 'sure', why: 'facts' },
    ],
  };

  it('opens the vacancy of a high score in a tab in the back, answers its form, and keeps it in the browser', async () => {
    const opened: string[] = [];
    Object.assign((globalThis as any).browser, {
      tabs: {
        create: async ({ url, active }: { url: string; active: boolean }) => (opened.push(`${url} ${active}`), { id: 7 }),
        remove: async () => {},
        get: async () => ({ id: 7, url: 'https://jobs.acme.com/1' }),
        update: async () => ({}),
        onUpdated: { addListener: (l: any) => l(7, { status: 'complete' }, { url: 'https://jobs.acme.com/1' }), removeListener: () => {} },
      },
      scripting: { executeScript: async () => [{ frameId: 0, documentId: 'd', result: { fields: FIELDS } }] },
    });
    apiReply = () => sse(JSON.stringify(apiCalls.length > 1 ? FORM : { ...ANSWER, score: { value: 80, points: [], calculation: [] } }));
    const { data } = await analyze(page('https://jobs.acme.com/1'));
    let prep: any = null;
    for (let i = 0; i < 100 && !prep; i++) {
      await new Promise((r) => setTimeout(r, 100));
      prep = await engine.handle({ op: 'formPrep', url: 'https://jobs.acme.com/1/apply' });
    }
    expect(opened).toEqual(['https://jobs.acme.com/1 false']);
    expect(apiCalls[1].messages[0].content).toContain('Do you need sponsorship?');
    expect(prep).toMatchObject({ id: data.clientId, status: 'ready' });
    // The page of Hirify's link analysed apart: another analysis shown gets the form of the one the tab was opened for.
    expect(await engine.handle({ op: 'formPrep', url: 'https://jobs.acme.com/1/apply', analysis: 'other' })).toBeNull();
    expect(await engine.handle({ op: 'formPrep', url: 'https://jobs.acme.com/1/apply', analysis: 'other', openedFor: data.clientId })).toMatchObject({ id: data.clientId });
    expect(prep.fields.map((f: any) => [f.answer, f.confidence])).toEqual([['me@example.com', 'sure'], ['No', 'sure'], [null, 'unknown']]);
  }, 20_000);
});

it('the forms status: the analyses above the score wait, those prepared are counted', async () => {
  // The companion is off and nothing gives the answers (the subscription): what is to be prepared stays waiting.
  stored.settings.provider = 'subscription';
  const store = await import('./store.ts');
  const at = new Date().toISOString();
  const add = (id: string, url: string, score: number, createdAt = at) =>
    store.remember([{ id, clientId: id, url, createdAt, description: 'x', data: { sessionId: id, result: { ...ANSWER, vacancy: { ...ANSWER.vacancy, position: id }, score: { value: score, points: [] } } } } as never]);
  await add('A', 'https://acme.com/jobs/pm-1', 80, '2026-01-01T00:00:00Z'); // however old
  await add('B', 'https://acme.com/jobs/pm-2', 40);
  await add('C', 'https://acme.com/jobs/pm-3', 90);
  await store.putPrep({ id: 'C', at, status: 'noform', woken: true });
  expect(await engine.handle({ op: 'formsStatus' })).toMatchObject({ waiting: ['A · Acme'], companionOff: true, counts: { ready: 0, noform: 1 } });
  // Sent, then analysed again: the new analysis is in no application, but it is the same vacancy.
  await add('S1', 'https://acme.com/jobs/pm-5', 80);
  await add('S2', 'https://acme.com/jobs/pm-5', 80);
  await store.putApplications([{ folder: 'f', sessionIds: ['S1'], urls: [], status: 'applied', appliedAt: at } as never]);
  expect(await engine.handle({ op: 'formsStatus' })).toMatchObject({ waiting: ['A · Acme'] });
  // The user applies to one below the score: it goes first, though older.
  await add('W', 'https://acme.com/jobs/pm-4', 40, '2025-01-01T00:00:00Z');
  stored.prepWanted = { W: at };
  expect(await engine.handle({ op: 'formsStatus' })).toMatchObject({ waiting: ['W · Acme', 'A · Acme'] });
  // Applying again to the one sent before: only that analysis.
  stored.prepWanted = { S1: at, S2: at };
  expect(await engine.handle({ op: 'formsStatus' })).toMatchObject({ waiting: ['S2 · Acme', 'A · Acme'] });
  // The resume opened from the older analysis of a vacancy: that one is tried, and first of all.
  await add('V1', 'https://hirify.me/v/9', 40, '2025-01-01T00:00:00Z');
  await add('V2', 'https://acme.com/jobs/pm-9', 80, '2025-02-01T00:00:00Z');
  await store.putApplications([{ folder: 'g', sessionIds: ['V1', 'V2'], urls: [], status: 'prepared' } as never]);
  stored.prepWanted = { V1: at };
  expect(await engine.handle({ op: 'formsStatus' })).toMatchObject({ waiting: ['V1 · Acme', 'A · Acme'] });
  // It has no form: the newer one is tried.
  await store.putPrep({ id: 'V1', at, status: 'noform', woken: true });
  expect(await engine.handle({ op: 'formsStatus' })).toMatchObject({ waiting: ['V2 · Acme', 'A · Acme'] });
  // Clicked on LinkedIn, where no form is read: the vacancy's other analysis is, whatever its score.
  await add('L1', 'https://www.linkedin.com/jobs/view/123456', 40, '2025-02-01T00:00:00Z');
  await add('L2', 'https://acme.com/jobs/pm-12', 40, '2025-01-01T00:00:00Z');
  await store.putApplications([{ folder: 'l', sessionIds: ['L1', 'L2'], urls: [], status: 'prepared' } as never]);
  stored.prepWanted = { L1: at };
  expect(await engine.handle({ op: 'formsStatus' })).toMatchObject({ waiting: ['L2 · Acme', 'A · Acme', 'V2 · Acme'] });
  // Its form is offered for the vacancy's other analysis too, on that page only.
  await store.putPrep({ id: 'V2', at, status: 'ready', startUrl: 'https://acme.com/jobs/pm-9', formUrl: 'https://acme.com/jobs/pm-9' });
  expect(await engine.handle({ op: 'formPrep', url: 'https://acme.com/jobs/pm-9/apply', analysis: 'V1' })).toMatchObject({ id: 'V2' });
  expect(await engine.handle({ op: 'formPrep', url: 'https://acme.com/jobs/pm-9/apply', analysis: 'A' })).toBeNull();
  // The panel names an analysis by its clientId, the application by its session id.
  await store.remember([{ id: 'V3', clientId: 'client-V3', url: 'https://hirify.me/v/10', createdAt: at, description: 'x', data: { sessionId: 'V3', clientId: 'client-V3', result: ANSWER } } as never]);
  await store.putApplications([{ folder: 'g', sessionIds: ['V1', 'V2', 'V3'], urls: [], status: 'prepared' } as never]);
  expect(await engine.handle({ op: 'formPrep', url: 'https://acme.com/jobs/pm-9/apply', analysis: 'client-V3' })).toMatchObject({ id: 'V2' });
  // A form made before its analysis had a session id.
  await store.putPrep({ id: 'client-V3', at, status: 'ready', startUrl: 'https://acme.com/jobs/pm-10', formUrl: 'https://acme.com/jobs/pm-10' });
  expect(await engine.handle({ op: 'formPrep', url: 'https://acme.com/jobs/pm-10', analysis: 'V1' })).toMatchObject({ id: 'client-V3', sessionId: 'V3' });
});
