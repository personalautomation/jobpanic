import { afterEach, expect, it, vi } from 'vitest';
import { setLang } from '../../shared/i18n.ts';
import { DEFAULT_SETTINGS } from './settings.ts';

vi.hoisted(() => void ((globalThis as any).__BUILD_ID__ = 'test'));
const { analyze, checkMail, searchWebThere } = await import('./companion.ts');
const { checkHirify, hirifyApplications, hirifyOriginalText, hirifySlug, revealHirify } = await import('./hirify.ts');
const { errorText } = await import('../../shared/problems.ts');

afterEach(() => vi.unstubAllGlobals());

it('never sends the Hirify key to the companion, also with the whole settings', async () => {
  const bodies: string[] = [];
  vi.stubGlobal('fetch', async (_: string, init: RequestInit) => (bodies.push(String(init.body)), Response.json({})));
  const s = { ...DEFAULT_SETTINGS, apiKey: 'anthropic-key', hirifyKey: 'hirify-secret' };
  await analyze(s, {} as any);
  await searchWebThere(s, 'id', {} as any);
  await checkMail(s);
  expect(bodies).toHaveLength(3);
  for (const body of bodies) {
    expect(body).toContain('anthropic-key');
    expect(body).not.toContain('hirify');
  }
});

it('checks the key without the cookies of the site', async () => {
  setLang('en');
  const fetched = vi.fn(async (_url: string, _init: RequestInit) => Response.json({ ok: true, data: { quota: { reveal: { remaining: 100 }, read: { remaining: 1000 } } } }));
  vi.stubGlobal('fetch', fetched);
  expect(await checkHirify('good')).toBe('Hirify accepts the key. Left: contact reveals: 100, vacancy views: 1000.');
  expect(fetched).toHaveBeenCalledWith('https://api.hirify.me/api/agent/me', expect.objectContaining({ credentials: 'omit', headers: expect.objectContaining({ authorization: 'Bearer good' }) }));
  expect(await checkHirify('ключ')).toContain('Copy it again');
  expect(fetched).toHaveBeenCalledTimes(1);
});

it('says why the key cannot be used', async () => {
  setLang('en');
  const answer = (f: () => Promise<Response>) => (vi.stubGlobal('fetch', f), checkHirify('k'));
  expect(await answer(async () => Response.json({ ok: false, error: { message: 'x' } }, { status: 401 }))).toContain('wrong or revoked');
  expect(await answer(async () => Response.json({ ok: false, error: { message: 'No access' } }, { status: 403 }))).toContain('HTTP 403, No access');
  expect(await answer(async () => new Response('<html>'))).toContain('answered with an error');
  expect(await answer(async () => { throw new TypeError('k'); })).toBe('No connection to Hirify.');
});

it('names a vacancy by the address of its page only', () => {
  expect(hirifySlug('https://hirify.me/jobs/1503532-project-manager-design-services?utm_source=subscription&v=1')).toBe('1503532-project-manager-design-services');
  expect(hirifySlug('https://www.hirify.me/ru/jobs/7-pm/')).toBe('7-pm');
  for (const url of ['https://hirify.me/jobs', 'https://hirify.me/jobs/python', 'https://evil.com/jobs/7-pm', 'https://hirify.me.evil.com/jobs/7-pm', 'x']) expect(hirifySlug(url)).toBeUndefined();
});

it('tells pages to apply on from other contacts', async () => {
  const fetched = vi.fn(async (_url: string, _init: RequestInit) =>
    Response.json({
      ok: true,
      data: {
        contacts: [{ type: 'url', value: 'https://acme.com/jobs/1' }, { type: 'email', value: 'hr@acme.com' }, 'https://t.me/acme_hr', { value: 'javascript:alert(1)' }, { value: 'https://acme.com/jobs/1' }, null, {}],
        charged: false,
        quota: { remaining: 99 },
      },
    }));
  vi.stubGlobal('fetch', fetched);
  expect(await revealHirify('k', '7-pm')).toEqual({ links: ['https://acme.com/jobs/1'], contacts: ['hr@acme.com', 'https://t.me/acme_hr', 'javascript:alert(1)'], charged: false, left: 99 });
  expect(fetched).toHaveBeenCalledExactlyOnceWith('https://api.hirify.me/api/agent/vacancies/7-pm/reveal', expect.objectContaining({ method: 'POST' }));
});

it('opens a LinkedIn short link to a chat as a contact, not a page', async () => {
  vi.stubGlobal('fetch', vi.fn(async (url: string) =>
    url.includes('lnkd.in/a')
      ? new Response('<a class="x" data-tracking-control-name="external_url_click" data-tracking-will-navigate href="https://t.me/nadzeya_recruiter">t.me</a>')
      : url.includes('lnkd.in')
        ? (() => { throw new TypeError('offline'); })()
        : Response.json({ ok: true, data: { contacts: ['nadzeya_recruiter', 'https://lnkd.in/a', 'https://lnkd.in/b'] } })));
  expect(await revealHirify('k', '7-pm')).toEqual({ links: ['https://lnkd.in/b'], contacts: ['nadzeya_recruiter'], charged: true });
});

it('keeps the words of an error answer out of the log', async () => {
  vi.stubGlobal('fetch', async () => Response.json({ ok: false, error: { message: 'write to hr@acme.com' } }, { status: 429 }));
  const e = await revealHirify('k', '7-pm').catch((e) => e);
  expect(e.message).toContain('hr@acme.com');
  expect(e.status).toBe(429);
  expect(errorText(e)).toBe('error answer');
});

it('reads the original text whatever its field, and nothing when there is none', async () => {
  const answer = (data: object) => (vi.stubGlobal('fetch', async () => Response.json({ ok: true, data })), hirifyOriginalText('k', '7-pm'));
  expect(await answer({ available: true, vacancy: { title: 'PM', body: `<p>${'word '.repeat(60)}</p>` } })).toMatch(/^word word/);
  expect(await answer({ available: false, reason: 'no text '.repeat(50) })).toBeNull();
  expect(await answer({ available: true, title: 'PM' })).toBeNull();
});

it('reads the text of the API as plain text: tags out, lines kept, entities decoded', async () => {
  vi.stubGlobal('fetch', async () => Response.json({ ok: true, data: { text: `<p>R&amp;D &gt; 3 years&#33;</p><ul><li>Jira &#x26; Confluence</li></ul>${'x '.repeat(120)}` } }));
  expect(await hirifyOriginalText('k', '1-pm')).toMatch(/^R&D > 3 years!\n\n- Jira & Confluence\nx x/);
});

it('reads the applications sent through Hirify with the times of their history, never a made-up one', async () => {
  const asked: string[] = [];
  const history: Record<string, object[]> = {
    56195: [{ stage: 'Applied', at: '2026-11-27T16:01:21+04:00' }, { stage: 'Rejected', at: '2026-12-03T14:13:37+04:00' }],
    // Refused, but the history has no time for it: no mark.
    56786: [{ stage: 'Applied', at: '2026-11-30T09:00:00Z' }],
    // No time of sending: left out.
    56805: [],
  };
  vi.stubGlobal('fetch', async (url: string) => {
    asked.push(url.replace(/^.*\/agent/, ''));
    const id = url.match(/application_id=(\d+)/)?.[1];
    if (id) return Response.json({ ok: true, data: { history: history[id] } });
    return Response.json({ ok: true, data: [
      { application_id: 56195, company: 'Andersen', url: 'https://hirify.me/jobs/1-pm', date_applied: '2026-11-27', stage: 'Rejected' },
      { application_id: 56786, company: 'VL', url: 'https://hirify.me/jobs/2-pm', date_applied: '2026-11-30', stage: 'Rejected' },
      { application_id: 56805, url: 'https://hirify.me/jobs/3-pm', date_applied: '2026-11-30', stage: 'Viewed' },
      { tracker_id: 5, url: 'https://x.com', stage: 'Applied' },
    ] });
  });
  expect(await hirifyApplications('k')).toEqual([
    { applicationId: 56195, url: 'https://hirify.me/jobs/1-pm', company: 'Andersen', stage: 'Rejected', appliedAt: '2026-11-27T12:01:21.000Z', rejectedAt: '2026-12-03T10:13:37.000Z' },
    { applicationId: 56786, url: 'https://hirify.me/jobs/2-pm', company: 'VL', stage: 'Rejected', appliedAt: '2026-11-30T09:00:00.000Z' },
  ]);
  expect(asked).toEqual(['/applications?source=hirify&per_page=50&page=1', '/application?application_id=56195', '/application?application_id=56786', '/application?application_id=56805']);
});
