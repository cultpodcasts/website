/**
 * Serves `/sitemap.xml` and `/sitemap-hubs-{n}.xml` from the R2 `content` bucket (RPP #1771 writes
 * `sitemap/sitemap.xml` and `sitemap/sitemap-hubs-{n}.xml` weekly; website#769 / RPP #1414 S5), with the static
 * `sitemap.xml` asset as the fallback. Fail open: a missing binding, a missing object or an R2 error never gives a 5xx.
 */

/** The R2 object surface the handler reads; `R2Bucket` satisfies it structurally. */
export interface SitemapObject {
  readonly httpEtag: string;
  readonly body: ReadableStream | null;
}

/** The R2 `Content` binding narrowed to what the handler needs. */
export interface SitemapBucket {
  get(key: string): Promise<SitemapObject | null>;
  head(key: string): Promise<{ readonly httpEtag: string } | null>;
}

/** The Pages static asset binding. */
export interface SitemapAssets {
  fetch(request: Request): Promise<Response>;
}

export interface SitemapEnv {
  /** Absent in local dev and in any environment where the bucket is not bound. */
  Content?: SitemapBucket;
  ASSETS?: SitemapAssets;
}

/** R2 folder RPP publishes into (`content:SitemapKeyPrefix`, default `sitemap`). */
export const sitemapKeyPrefix = 'sitemap';
export const sitemapIndexPath = '/sitemap.xml';
/**
 * Exactly the two published shapes. The chunk number is 1..999999 with no leading zero, so the R2 key is always
 * `sitemap/sitemap-hubs-{n}.xml` built from this match: no slash, dot-dot, encoding or query can reach the key.
 */
const sitemapPath = /^\/(sitemap\.xml|sitemap-hubs-[1-9][0-9]{0,5}\.xml)$/;

/**
 * Weekly files: the browser/crawler cache TTL (one hour) lets a fresh Sunday run show up the same day. The Worker does not
 * use the Cache API, so there is no edge cache: every fetch is a Worker invocation plus an R2 read.
 */
export const sitemapCacheControl = 'public, max-age=3600';
/** The static fallback is short-lived so the R2 file takes over soon after it is first published. */
export const sitemapFallbackCacheControl = 'public, max-age=300';
export const sitemapContentType = 'application/xml; charset=utf-8';

/**
 * Response for a sitemap path, or null when the path is not a sitemap path (the caller carries on, SSR included).
 * - GET / HEAD from R2 (200, or 304 on a matching `If-None-Match`), ETag passed through.
 * - Absent object, R2 error or no binding: the static `sitemap.xml` for the index path, a clean 404 for a chunk path.
 * - Any other method on a sitemap path: 405.
 */
export async function serveSitemap(request: Request, env: SitemapEnv): Promise<Response | null> {
  const url = new URL(request.url);
  const match = sitemapPath.exec(url.pathname);
  if (!match) {
    return null;
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('Method Not Allowed', { status: 405, headers: { Allow: 'GET, HEAD' } });
  }
  const file = match[1];
  const head = request.method === 'HEAD';

  const fromR2 = await readFromR2(env.Content, `${sitemapKeyPrefix}/${file}`, head);
  if (fromR2) {
    const etag = fromR2.httpEtag;
    const headers = new Headers({
      'Content-Type': sitemapContentType,
      'Cache-Control': sitemapCacheControl,
      'X-Content-Type-Options': 'nosniff',
      'X-Sitemap-Source': 'r2'
    });
    if (etag) {
      headers.set('ETag', etag);
    }
    if (etag && matchesIfNoneMatch(request.headers.get('If-None-Match'), etag)) {
      void fromR2.body?.cancel().catch(() => undefined);
      return new Response(null, { status: 304, headers });
    }
    return new Response(head ? null : fromR2.body, { status: 200, headers });
  }

  return fallback(request, url, env, file === 'sitemap.xml');
}

type R2Read = { readonly httpEtag: string; readonly body: ReadableStream | null } | null;

/** One R2 read that fails open: a missing binding, a missing object, a rejection or a synchronous throw is "nothing". */
async function readFromR2(bucket: SitemapBucket | undefined, key: string, head: boolean): Promise<R2Read> {
  if (!bucket) {
    return null;
  }
  try {
    if (head) {
      const found = await bucket.head(key);
      return found ? { httpEtag: found.httpEtag, body: null } : null;
    }
    return (await bucket.get(key)) ?? null;
  } catch (error) {
    console.warn('sitemap R2 read failed, falling back', key, error);
    return null;
  }
}

async function fallback(request: Request, url: URL, env: SitemapEnv, isIndex: boolean): Promise<Response> {
  if (!isIndex || !env.ASSETS) {
    return notFound();
  }
  try {
    const asset = await env.ASSETS.fetch(new Request(new URL(sitemapIndexPath, url), { method: request.method }));
    if (!asset.ok) {
      return notFound();
    }
    const headers = new Headers(asset.headers);
    headers.set('Content-Type', sitemapContentType);
    headers.set('Cache-Control', sitemapFallbackCacheControl);
    headers.set('X-Content-Type-Options', 'nosniff');
    headers.set('X-Sitemap-Source', 'static');
    return new Response(request.method === 'HEAD' ? null : asset.body, { status: 200, headers });
  } catch (error) {
    console.warn('sitemap static fallback failed', error);
    return notFound();
  }
}

function notFound(): Response {
  return new Response('Not Found', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });
}

/** RFC 9110 weak comparison of a quoted-etag list (or `*`) against the object's ETag. */
function matchesIfNoneMatch(header: string | null, etag: string): boolean {
  if (!header) {
    return false;
  }
  const strip = (value: string) => value.trim().replace(/^W\//, '');
  const target = strip(etag);
  return header.split(',').some(candidate => candidate.trim() === '*' || strip(candidate) === target);
}
