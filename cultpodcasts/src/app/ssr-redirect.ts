/**
 * A moved item's 301 (old id link, stored-casing or new-kind address) is cached only briefly: a later rename must
 * not leave returning visitors on the old target. Without a header a browser keeps a 301 indefinitely.
 */
export const MOVED_KIND_REDIRECT_CACHE_CONTROL = "public, max-age=300";

/**
 * The worker's response for a redirect the Angular render asked for (`RESPONSE_INIT` status + Location). It carries a
 * `Cache-Control` the render set (an attached-episode 301 is cached only briefly, website #793); `Response.redirect`
 * has no way to add one.
 */
export function ssrRedirectResponse(target: URL, status: number, cacheControl: string | null): Response {
  const headers = new Headers({ Location: target.href });
  if (cacheControl) {
    headers.set("Cache-Control", cacheControl);
  }
  return new Response(null, { status, headers });
}
