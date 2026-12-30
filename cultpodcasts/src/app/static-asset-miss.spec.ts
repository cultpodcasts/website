import { serveStaticAsset } from './static-asset-miss';

/** Pages without a 404 page: what exists is served, anything else gets the app's HTML. */
function assets(files: Record<string, string>) {
  return {
    fetch: async (request: Request) => {
      const type = files[new URL(request.url).pathname];
      const headers = { 'Content-Type': type ?? 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=14400' };
      return request.headers.has('If-None-Match')
        ? new Response(null, { status: 304 })
        : new Response('body', { headers });
    }
  };
}

const files = { '/main-A.js': 'application/javascript', '/assets/a.woff2': 'font/woff2' };
const ask = (path: string, headers?: Record<string, string>) =>
  serveStaticAsset(new Request(`https://cultpodcasts.com${path}`, { headers }), assets(files));

describe('business rule: a missing static file is a 404 that nothing caches, never the app page', () => {
  it('answers 404 with no-store for a missing script, stylesheet or asset', async () => {
    for (const path of ['/chunk-DOESNOTEXIST1.js', '/styles-OLD.css', '/assets/gone.svg', '/a.mjs', '/favicon.ico']) {
      const response = (await ask(path))!;
      expect([path, response.status, response.headers.get('Cache-Control')]).toEqual([path, 404, 'no-store']);
      expect(response.headers.get('Content-Type')).toContain('text/plain');
    }
  });

  it('serves files that exist as they are, keeping their caching', async () => {
    for (const path of Object.keys(files)) {
      const response = (await ask(path))!;
      expect(response.status).toBe(200);
      expect(response.headers.get('Cache-Control')).toBe('public, max-age=14400');
    }
    expect((await ask('/main-A.js', { 'If-None-Match': '"x"' }))!.status).toBe(304);
  });

  it('does not confirm a cached copy of the app page under a script address', async () => {
    expect((await ask('/chunk-GONE.js', { 'If-None-Match': '"app-page"' }))!.status).toBe(404);
  });

  it('leaves app routes alone', async () => {
    for (const path of ['/', '/search/node.js', '/podcast/Some%20Show', '/discovery-review/abc', '/content/terms-and-conditions']) {
      expect(await ask(path), path).toBeNull();
    }
  });
});
