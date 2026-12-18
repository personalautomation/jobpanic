// What a page on the phone cannot fetch from another site (no CORS: the Hirify API, the ATS boards, a vacancy's page)
// goes through the companion's /proxy (companion/src/phone.ts). The Anthropic API answers a browser itself.
const nativeFetch = globalThis.fetch.bind(globalThis);

export interface Proxied { status: number; url: string; contentType: string; body: string }

export async function companionFetch(url: string, init: RequestInit = {}): Promise<Proxied> {
  const headers = Object.fromEntries(new Headers(init.headers).entries());
  const r = await nativeFetch('/proxy', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ url, method: init.method, headers, body: typeof init.body === 'string' ? init.body : undefined }),
    signal: init.signal,
  });
  const d = (await r.json()) as Proxied | { failed: string } | { error: string };
  if ('failed' in d) throw new TypeError(d.failed); // as fetch's own "Failed to fetch"
  if ('error' in d) throw new TypeError(d.error);
  return d;
}

const direct = (url: URL) => url.origin === location.origin || url.hostname === 'api.anthropic.com';

export function patchFetch(): void {
  globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input), location.href);
    if (direct(url)) return nativeFetch(input, init);
    const r = await companionFetch(url.href, init);
    const empty = [101, 204, 205, 304].includes(r.status);
    return new Response(empty ? null : r.body, { status: r.status, headers: { 'content-type': r.contentType } });
  };
}
