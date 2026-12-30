/**
 * A file that does not exist must be a 404 that no cache keeps.
 *
 * Without this, Pages answers any unknown path with the single-page app's HTML, status 200. A script asked for while
 * it was absent (during a release) was then cached as a page for hours, and reloading did not clear it.
 */

/** The Pages static asset binding. */
export interface StaticAssets {
  fetch(request: Request): Promise<Response>;
}

/** Files under `/assets/` and files at the root with a static extension. App routes never match. */
const STATIC_PATH = /^\/(?:assets\/.+|[^/]+\.(?:m?js|css|map|json|webmanifest|png|jpe?g|gif|svg|webp|avif|ico|woff2?|ttf|otf))$/i;

/** The response for a static file path, or null when the path is not one (carry on to the app). */
export async function serveStaticAsset(request: Request, assets: StaticAssets): Promise<Response | null> {
  if (!STATIC_PATH.test(new URL(request.url).pathname)) {
    return null;
  }
  const response = await assets.fetch(request);
  // A 304 says nothing about the type: a cached copy of the app page would be confirmed for ever.
  const probe = response.status === 304
    ? await assets.fetch(new Request(request.url, { method: 'HEAD' }))
    : response;
  if (!probe.headers.get('Content-Type')?.toLowerCase().startsWith('text/html')) {
    return response;
  }
  return new Response('Not found', {
    status: 404,
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }
  });
}
