// The requests of the panel's tab, kept for a while to be saved with a press in a form (lib/forms.ts): collected to
// learn later how each site sends an application. Only observed, never changed. Values are not kept: they can be
// answers or tokens.
import type { FormRequest } from '../../shared/forms.ts';

/** Images, fonts, styles and scripts say nothing about the form. */
const KINDS = ['main_frame', 'sub_frame', 'xmlhttprequest', 'ping', 'other'] as const;
/** Longer than a press's window (30 s after it) and its readings. */
const KEEP_MS = 120_000;
/** Of a body only its start is looked into for file names and operations (UTF-8, as browsers send them). */
const LOOK_BYTES = 256 * 1024;
const utf8 = new TextDecoder();

/** Of the query's values only an operation's name (`op=ApiSubmitApplication`): the others can be answers or tokens. */
export function cleanUrl(href: string): string {
  try {
    const u = new URL(href);
    const query = [...u.searchParams].map(([k, v]) => (/^(?:op|operation|operationName)$/i.test(k) && /^[A-Za-z][\w.:-]{0,99}$/.test(v) ? `${k}=${v}` : `${k}=…`));
    return u.origin + u.pathname + (query.length ? `?${query.join('&')}` : '');
  } catch {
    return '';
  }
}

interface Body {
  formData?: Record<string, unknown>;
  raw?: { bytes?: ArrayBuffer; file?: string }[];
}

/** The size, the names of the form's fields, file names and GraphQL operations: never a value. */
export function bodyOf(body?: Body | null): FormRequest['body'] | undefined {
  if (!body) return undefined;
  const keys = body.formData ? Object.keys(body.formData) : undefined;
  const files = new Set<string>();
  const operations = new Set<string>();
  let size = 0;
  let text = '';
  for (const part of body.raw ?? []) {
    if (part.file) files.add(part.file.split(/[\\/]/).pop()!);
    if (!part.bytes) continue;
    if (size < LOOK_BYTES) text += utf8.decode(new Uint8Array(part.bytes, 0, Math.min(part.bytes.byteLength, LOOK_BYTES - size)));
    size += part.bytes.byteLength;
  }
  for (const [, name] of text.matchAll(/filename="([^"\r\n]{1,200})"/g)) files.add(name!);
  for (const [, name] of text.matchAll(/"operationName"\s*:\s*"(\w{1,100})"/g)) operations.add(name!);
  return {
    size,
    ...(!!keys?.length && { keys }),
    ...(!!files.size && { files: [...files] }),
    ...(!!operations.size && { operations: [...operations] }),
  };
}

const header = (headers: { name: string; value?: string }[] | undefined, name: string) =>
  headers?.find((h) => h.name.toLowerCase() === name)?.value?.split(';')[0]?.trim() || undefined;

export interface Traffic {
  /** The requests begun in this time, as they are now. */
  between(from: number, to: number): FormRequest[];
  stop(): void;
}

/** Without the permission (Chrome still has the old manifest) nothing is kept. */
export function watchTraffic(tabId: number): Traffic {
  const wr = browser.webRequest;
  if (!wr) return { between: () => [], stop: () => {} };
  const seen = new Map<string, FormRequest & { t: number }>();
  const filter = { urls: ['<all_urls>'], tabId, types: [...KINDS] };

  const onBefore = (d: { requestId: string; timeStamp: number; method: string; url: string; type: string; requestBody?: Body | null }) => {
    const now = Date.now();
    for (const [id, r] of seen) { // in the order they began
      if (now - r.t <= KEEP_MS) break;
      seen.delete(id);
    }
    const url = cleanUrl(d.url);
    if (!url.startsWith('http')) return undefined;
    const body = bodyOf(d.requestBody);
    seen.set(d.requestId, { id: d.requestId, t: d.timeStamp, at: new Date(d.timeStamp).toISOString(), method: d.method, url, kind: d.type, ...(body && { body }) });
    return undefined;
  };
  const onSend = (d: { requestId: string; requestHeaders?: { name: string; value?: string }[] }) => {
    const r = seen.get(d.requestId);
    const sent = header(d.requestHeaders, 'content-type');
    if (r && sent) r.sent = sent;
  };
  const onDone = (d: { requestId: string; statusCode: number; responseHeaders?: { name: string; value?: string }[] }) => {
    const r = seen.get(d.requestId);
    if (!r) return;
    r.status = d.statusCode;
    const got = header(d.responseHeaders, 'content-type');
    if (got) r.got = got;
  };
  const onError = (d: { requestId: string; error: string }) => {
    const r = seen.get(d.requestId);
    if (r) r.error = d.error;
  };

  wr.onBeforeRequest.addListener(onBefore as any, filter as any, ['requestBody']);
  wr.onSendHeaders.addListener(onSend as any, filter as any, ['requestHeaders']);
  wr.onCompleted.addListener(onDone as any, filter as any, ['responseHeaders']);
  wr.onErrorOccurred.addListener(onError as any, filter as any);

  return {
    between: (from, to) => [...seen.values()].filter((r) => r.t >= from && r.t <= to).map(({ t, ...r }) => r),
    stop() {
      wr.onBeforeRequest.removeListener(onBefore as any);
      wr.onSendHeaders.removeListener(onSend as any);
      wr.onCompleted.removeListener(onDone as any);
      wr.onErrorOccurred.removeListener(onError as any);
      seen.clear();
    },
  };
}
