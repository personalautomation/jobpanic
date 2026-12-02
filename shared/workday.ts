// The search on a Workday board: the extension asks with fetch, the companion (when Workday refuses the
// browser) with curl; the request and the reading of its answer are the same.
import type { BoardRef } from './source.ts';

export interface WorkdayRequest {
  url: string;
  body: object;
  /** Jobs in the answer; null when it is not a list of jobs (refused, an error page). */
  read: (data: any) => { title: string; url: string }[] | null;
}

/** slug = "<company>/<site>", url = https://<company>.wdN.myworkdayjobs.com/<site>; null for anything else. */
export function workdayRequest({ slug, url }: Pick<BoardRef, 'slug' | 'url'>, title: string): WorkdayRequest | null {
  const [co, site] = slug.split('/');
  let base: URL;
  try {
    base = new URL(url);
  } catch {
    return null;
  }
  if (!co || !site || base.protocol !== 'https:' || !base.hostname.endsWith('.myworkdayjobs.com')) return null;
  return {
    url: `${base.origin}/wday/cxs/${co}/${site}/jobs`,
    body: { appliedFacets: {}, limit: 20, offset: 0, searchText: title },
    read: (data) =>
      Array.isArray(data?.jobPostings) ? data.jobPostings.map((j: any) => ({ title: j.title, url: `${base.origin}/${site}${j.externalPath}` })) : null,
  };
}
