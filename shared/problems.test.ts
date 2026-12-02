import { describe, expect, it } from 'vitest';
import { type Problem, addProblem, errorStack, errorText, isProblem, mergeProblems, problemLine, redact, withLog } from './problems.ts';

const problem = (over: Partial<Problem> = {}): Problem => ({
  at: '2026-12-01T11:00:00.000Z', lastAt: '2026-12-01T11:00:00.000Z', count: 1, expected: false, where: 'panel',
  build: '2026-12-01T11:31:58.946Z', what: 'memory not synced', error: 'Error: x', ...over,
});

describe('nothing private gets into the log', () => {
  it('hides keys and the paths of web addresses', () => {
    expect(redact('key sk-ant-api03-AbC_d-1 bad')).toBe('key sk-ant-*** bad');
    expect(redact('open https://user:pw@www.linkedin.com/jobs/view/1?trk=x#y now')).toBe('open https://www.linkedin.com now');
    expect(redact('(HTTPS://acme.com?job=1)')).toBe('(HTTPS://acme.com)');
    expect(redact('https://localhost.evil.com/secret')).toBe('https://localhost.evil.com');
  });
  it('hides the whole address, whatever it holds', () => {
    for (const path of ['/jobs/SECRET(x)SECRET', '/a,SECRET', "/it's-SECRET?q=('SECRET')", "/a'(SECRET),SECRET", '/a"SECRET', '\\SECRET', '(SECRET)', ',SECRET'])
      for (const [before, after] of [['', ''], ['"', '" failed'], ["'", "'."], ['(', ') x'], ['see ', ', then']]) {
        expect(redact(`${before}https://acme.com${path}${after}`)).not.toContain('SECRET');
        expect(redact(`${before}https://acme.com${path}${after}`)).toMatch(/https:\/\/acme\.com.*$/);
      }
    expect(redact("at 'https://acme.com/a(b)c', then")).toBe("at 'https://acme.com', then");
    expect(redact('http://localhost:7878/a,https://acme.com/SECRET')).toBe('http://localhost:7878/a');
  });
  it("keeps only the host of the page in Chrome's message", () => {
    const message = (url: string) => redact(`Error: Cannot access contents of url "${url}". Extension manifest must request permission to access this host.`);
    for (const path of ['/jobs/SECRET', '/a"b" SECRET', "/o'SECRET(x),SECRET#SECRET"])
      expect(message(`https://www.acme.com${path}`)).toBe('Error: Cannot access contents of url "acme.com". Extension manifest must request permission to access this host.');
    expect(message('file:///C:/SECRET/cv.pdf')).not.toContain('SECRET');
  });
  it('keeps what finds the place in the code', () => {
    expect(redact('http://127.0.0.1:7878/sessions/S1/chat?x=1')).toBe('http://127.0.0.1:7878/sessions/S1/chat');
    expect(redact('at run (chrome-extension://abc/chunks/panel.js:10:5)')).toBe('at run (chrome-extension://abc/chunks/panel.js:10:5)');
    expect(redact('at chrome-extension://abc/chat.html?id=S1:1:2')).toBe('at chrome-extension://abc/chat.html:1:2');
  });
  it('never quotes the page or the model', () => {
    expect(errorText(withLog(new Error('Not JSON: SECRET ANSWER'), 'the answer is not valid JSON'))).toBe('the answer is not valid JSON');
    let e: unknown;
    try {
      JSON.parse('SECRET ANSWER');
    } catch (x) {
      e = x;
    }
    expect(errorText(e)).toBe('SyntaxError: not valid JSON');
    // The Anthropic SDK rewraps it under its own name.
    const named = (name: string, message: string, more = {}) => Object.assign(new Error(message), { name }, more);
    expect(errorText(named('AnthropicError', (e as Error).message))).toBe('AnthropicError: not valid JSON');
    expect(errorText(named('AnthropicError', 'Unable to parse tool parameter JSON from model. JSON: {"a": "SECRET'))).toBe('AnthropicError: not valid JSON');
    expect(errorText((e as Error).message)).toBe('not valid JSON');
    expect(errorText(named('APIError', '"SECRET"', { status: undefined, type: null }))).toBe('APIError: unknown error in the stream');
    expect(errorText(named('APIError', '{"error":{"message":"SECRET"}}', { type: 'overloaded_error' }))).toBe('APIError: overloaded_error');
  });
  it('keeps what is no quote', () => {
    expect(errorText(Object.assign(new Error('400 invalid JSON schema'), { status: 400 }))).toBe('Error: 400 invalid JSON schema');
    expect(errorText(new Error("ENOENT: open 'meta.json'"))).toBe("Error: ENOENT: open 'meta.json'");
  });
  it('takes only the frames of a stack, not the lines of the message', () => {
    for (const message of ['SECRET\nsecond line', 'x\n    at SECRET Corp we build', 'x\n    at SECRET (<anonymous>)\n    at SECRET (https://a.com/b.js:1:2)']) {
      expect(errorStack(new Error(message))).toMatch(/^at .*problems\.test\.ts:\d+:\d+\)?\n/);
      expect(errorStack(new Error(message))).not.toMatch(/SECRET|second line/);
    }
    const e = new Error('m');
    e.stack = 'Error: changed\n    at SECRET we start at 10:30:45\n    at run (chrome-extension://abc/chunks/panel.js:12:5)\n    at chrome-extension://abc/background.js:1:2\n    at new Promise (<anonymous>)\n    at native';
    expect(errorStack(e)).toBe('at run (chrome-extension://abc/chunks/panel.js:12:5)\nat chrome-extension://abc/background.js:1:2\nat new Promise (<anonymous>)\nat native');
  });
  it('takes anything thrown', () => {
    expect(errorText('text sk-ant-abc')).toBe('text sk-ant-***');
    expect(errorText(undefined)).toBe('undefined');
    expect(errorText(new Error('y'.repeat(2000)))).toHaveLength(500);
  });
});

it('counts the same problem once, the latest last, and keeps a limited number', () => {
  let list = addProblem([], problem());
  list = addProblem(list, problem({ error: 'Error: other' }));
  list = addProblem(list, problem({ at: '2026-12-01T12:00:00.000Z', lastAt: '2026-12-01T12:00:00.000Z' }));
  expect(list.map((p) => [p.error, p.count, p.at.slice(11, 13), p.lastAt.slice(11, 13)])).toEqual([['Error: other', 1, '11', '11'], ['Error: x', 2, '11', '12']]);
  expect(addProblem(list, problem({ build: '2026-12-02T00:00:00.000Z' }))).toHaveLength(3); // another build: another problem
  expect(addProblem(list, problem({ sessionId: 'S1' }))).toHaveLength(3); // of another session too
  expect(addProblem(list, problem({ error: 'third' }), 2).map((p) => p.error)).toEqual(['Error: x', 'third']);
});

it('says the version, the place and the details in one line', () => {
  const line = problemLine(problem({ backgroundBuild: '2026-12-01T11:20:36.400Z', status: 503, site: 'acme.com', sessionId: 'S1' }));
  expect(line).toMatch(/^\[JobPanic \d\d\.\d\d \d\d:31 · panel, background \d\d\.\d\d \d\d:20\] memory not synced: Error: x \(HTTP 503, acme\.com, session S1\)$/);
  expect(problemLine(problem({ backgroundBuild: problem().build }))).not.toContain('background');
});

it('accepts only entries of its own shape', () => {
  expect(isProblem(problem({ stack: 'at x', status: 400 }))).toBe(true);
  for (const bad of [null, {}, { ...problem(), count: '1' }, { ...problem(), error: 'x'.repeat(1001) }, { ...problem(), stack: 1 }]) expect(isProblem(bad)).toBe(false);
});

it('replaces a sent entry with its newer version and keeps the others', () => {
  const a = problem();
  const b = problem({ at: '2026-12-01T13:00:00.000Z' }); // the same error after the browser's list was cleared
  expect(mergeProblems([a, b], [{ ...a, count: 5 }]).map((p) => p.count)).toEqual([1, 5]);
  expect(mergeProblems([a, b], [problem({ error: 'x' })], 2)).toHaveLength(2);
  expect(mergeProblems([a], [{ ...a, sessionId: 'S1' }])).toHaveLength(2);
});

it('keeps anonymous async frames, which name the caller', () => {
  const e = new Error('x');
  e.stack = ['Error: x', '    at companion (chrome-extension://abc/background.js:40:9)', '    at async chrome-extension://abc/background.js:12:5',
    '    at async Promise.all (index 0)', '    at async file:///home/a/server.ts:388:15', ' at Acme Bank, Lisbon', ' at async Acme Bank'].join('\n');
  expect(errorStack(e)!.split('\n')).toEqual([
    'at companion (chrome-extension://abc/background.js:40:9)', 'at async chrome-extension://abc/background.js:12:5',
    'at async Promise.all (index 0)', 'at async file:///home/a/server.ts:388:15',
  ]);
});
