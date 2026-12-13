import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SitemapAssets, SitemapBucket, SitemapEnv, serveSitemap } from './sitemap-r2';

const origin = 'https://example.test';
const indexXml = '<sitemapindex><sitemap><loc>https://cultpodcasts.com/sitemap-hubs-1.xml</loc></sitemap></sitemapindex>';
const chunkXml = '<urlset><url><loc>https://cultpodcasts.com/news/Panorama</loc></url></urlset>';
const staticXml = '<urlset><url><loc>https://cultpodcasts.com/</loc></url></urlset>';

function fakeBucket(objects: Record<string, { body: string; etag: string }>, fail?: 'get' | 'head' | 'throw-sync'): SitemapBucket & { keys: string[] } {
  const keys: string[] = [];
  return {
    keys,
    get: (key: string) => {
      keys.push(key);
      if (fail === 'throw-sync') {
        throw new Error('sync boom');
      }
      if (fail === 'get') {
        return Promise.reject(new Error('r2 boom'));
      }
      const found = objects[key];
      return Promise.resolve(found ? { httpEtag: found.etag, body: new Response(found.body).body } : null);
    },
    head: (key: string) => {
      keys.push(key);
      if (fail === 'head') {
        return Promise.reject(new Error('r2 boom'));
      }
      const found = objects[key];
      return Promise.resolve(found ? { httpEtag: found.etag } : null);
    }
  };
}

function fakeAssets(): SitemapAssets & { requested: string[] } {
  const requested: string[] = [];
  return {
    requested,
    fetch: async (request: Request) => {
      requested.push(new URL(request.url).pathname);
      return new Response(staticXml, { headers: { 'Content-Type': 'text/xml', ETag: '"static"' } });
    }
  };
}

const stored = {
  'sitemap/sitemap.xml': { body: indexXml, etag: '"idx"' },
  'sitemap/sitemap-hubs-1.xml': { body: chunkXml, etag: '"c1"' }
};

function get(path: string, env: SitemapEnv, init?: RequestInit) {
  return serveSitemap(new Request(origin + path, init), env);
}

describe('serveSitemap', () => {
  it('SITEMAP-R2-INDEX: /sitemap.xml is served from R2 key sitemap/sitemap.xml as application/xml', async () => {
    const bucket = fakeBucket(stored);
    const response = (await get('/sitemap.xml', { Content: bucket, ASSETS: fakeAssets() }))!;
    expect(response.status).toBe(200);
    expect(await response.text()).toBe(indexXml);
    expect(response.headers.get('Content-Type')).toBe('application/xml; charset=utf-8');
    expect(response.headers.get('X-Sitemap-Source')).toBe('r2');
    expect(bucket.keys).toEqual(['sitemap/sitemap.xml']);
  });

  it('SITEMAP-R2-CHUNK: /sitemap-hubs-{n}.xml is served from R2 key sitemap/sitemap-hubs-{n}.xml', async () => {
    const bucket = fakeBucket(stored);
    const response = (await get('/sitemap-hubs-1.xml', { Content: bucket }))!;
    expect(response.status).toBe(200);
    expect(await response.text()).toBe(chunkXml);
    expect(bucket.keys).toEqual(['sitemap/sitemap-hubs-1.xml']);
  });

  it('SITEMAP-R2-HEADERS: the response caches for an hour, passes the R2 ETag through and forbids sniffing', async () => {
    const response = (await get('/sitemap.xml', { Content: fakeBucket(stored) }))!;
    expect(response.headers.get('Cache-Control')).toBe('public, max-age=3600');
    expect(response.headers.get('ETag')).toBe('"idx"');
    expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff');
  });

  it('SITEMAP-R2-304: a matching If-None-Match (strong, weak, list or *) gets 304 with no body; a stale one gets 200', async () => {
    const env = { Content: fakeBucket(stored) };
    for (const header of ['"idx"', 'W/"idx"', '"x", "idx"', '*']) {
      const response = (await get('/sitemap.xml', env, { headers: { 'If-None-Match': header } }))!;
      expect(response.status, header).toBe(304);
      expect(response.headers.get('ETag')).toBe('"idx"');
      expect(await response.text()).toBe('');
    }
    expect((await get('/sitemap.xml', env, { headers: { 'If-None-Match': '"old"' } }))!.status).toBe(200);
  });

  it('SITEMAP-R2-HEAD: HEAD returns the same headers as GET with no body, using a head read', async () => {
    const bucket = fakeBucket(stored);
    const response = (await get('/sitemap.xml', { Content: bucket }, { method: 'HEAD' }))!;
    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toBe('application/xml; charset=utf-8');
    expect(response.headers.get('ETag')).toBe('"idx"');
    expect(response.headers.get('Cache-Control')).toBe('public, max-age=3600');
    expect(await response.text()).toBe('');
  });

  it('SITEMAP-FALLBACK-ABSENT: /sitemap.xml falls back to the static asset when R2 has no object', async () => {
    const assets = fakeAssets();
    const response = (await get('/sitemap.xml', { Content: fakeBucket({}), ASSETS: assets }))!;
    expect(response.status).toBe(200);
    expect(await response.text()).toBe(staticXml);
    expect(response.headers.get('X-Sitemap-Source')).toBe('static');
    expect(response.headers.get('Content-Type')).toBe('application/xml; charset=utf-8');
    expect(response.headers.get('Cache-Control')).toBe('public, max-age=300');
    expect(assets.requested).toEqual(['/sitemap.xml']);
  });

  it('SITEMAP-FALLBACK-UNBOUND: with no Content binding (local dev) /sitemap.xml is the static asset, never an error', async () => {
    const response = (await get('/sitemap.xml', { ASSETS: fakeAssets() }))!;
    expect(response.status).toBe(200);
    expect(await response.text()).toBe(staticXml);
  });

  it('SITEMAP-FALLBACK-R2-ERROR: a rejected, a head-rejected or a synchronously throwing R2 read falls back instead of a 5xx', async () => {
    for (const fail of ['get', 'throw-sync'] as const) {
      const response = (await get('/sitemap.xml', { Content: fakeBucket(stored, fail), ASSETS: fakeAssets() }))!;
      expect(response.status, fail).toBe(200);
      expect(await response.text()).toBe(staticXml);
    }
    const head = (await get('/sitemap.xml', { Content: fakeBucket(stored, 'head'), ASSETS: fakeAssets() }, { method: 'HEAD' }))!;
    expect(head.status).toBe(200);
    expect(head.headers.get('X-Sitemap-Source')).toBe('static');
  });

  it('SITEMAP-FALLBACK-HEAD: a HEAD that falls back to the static asset has no body', async () => {
    const response = (await get('/sitemap.xml', { Content: fakeBucket({}), ASSETS: fakeAssets() }, { method: 'HEAD' }))!;
    expect(response.status).toBe(200);
    expect(await response.text()).toBe('');
  });

  it('SITEMAP-FALLBACK-NO-ASSET: no asset binding, or an asset that is not 200, gives a clean 404 rather than a 5xx', async () => {
    expect((await get('/sitemap.xml', { Content: fakeBucket({}) }))!.status).toBe(404);
    const missing: SitemapAssets = { fetch: async () => new Response('nope', { status: 404 }) };
    expect((await get('/sitemap.xml', { ASSETS: missing }))!.status).toBe(404);
    const throwing: SitemapAssets = { fetch: async () => { throw new Error('assets boom'); } };
    expect((await get('/sitemap.xml', { ASSETS: throwing }))!.status).toBe(404);
  });

  it('SITEMAP-CHUNK-404: a chunk with no R2 object, an R2 error or no binding is a 404, never the static index', async () => {
    const assets = fakeAssets();
    for (const env of [{ Content: fakeBucket({}), ASSETS: assets }, { Content: fakeBucket(stored, 'get'), ASSETS: assets }, { ASSETS: assets }]) {
      const response = (await get('/sitemap-hubs-7.xml', env))!;
      expect(response.status).toBe(404);
      expect(response.headers.get('Cache-Control')).toBe('no-store');
    }
    expect(assets.requested).toEqual([]);
  });

  it('SITEMAP-ROUTE-EXACT: only /sitemap.xml and /sitemap-hubs-{n}.xml (n 1..999999, no leading zero) are handled', async () => {
    const bucket = fakeBucket(stored);
    const env = { Content: bucket, ASSETS: fakeAssets() };
    for (const path of [
      '/sitemap.xml/', '/Sitemap.xml', '/sitemap.xml.gz', '/sitemap-hubs-0.xml', '/sitemap-hubs-01.xml', '/sitemap-hubs-1000000.xml',
      '/sitemap-hubs-.xml', '/sitemap-hubs-1.xml/', '/sitemap-hubs-a.xml', '/sitemap-hubs-1x.xml', '/sitemap-hubs-1.XML',
      '/sitemap-hubs-1.xml.bak', '/podcast/sitemap.xml', '/sitemap-other.xml', '/sitemap'
    ]) {
      expect(await get(path, env), path).toBeNull();
    }
    expect(bucket.keys).toEqual([]);
    for (const path of ['/sitemap-hubs-1.xml', '/sitemap-hubs-999999.xml']) {
      expect(await get(path, env), path).not.toBeNull();
    }
  });

  it('SITEMAP-NO-TRAVERSAL: encoded or dotted paths and query strings cannot choose another R2 key', async () => {
    const bucket = fakeBucket(stored);
    const env = { Content: bucket };
    for (const path of ['/sitemap-hubs-1.xml/../x', '/sitemap-hubs-1%2F..%2Fx.xml', '/sitemap-hubs-..%2F1.xml']) {
      expect(await get(path, env), path).toBeNull();
    }
    const response = (await get('/sitemap.xml?key=secret&../x', env))!;
    expect(response.status).toBe(200);
    // The URL parser collapses dot segments (even %2e%2e) before routing, so this is the plain index path.
    expect((await get('/%2e%2e/sitemap.xml', env))!.status).toBe(200);
    expect(bucket.keys).toEqual(['sitemap/sitemap.xml', 'sitemap/sitemap.xml']);
  });

  it('SITEMAP-METHODS: only GET and HEAD are served; POST gets 405 with Allow and never reads R2', async () => {
    const bucket = fakeBucket(stored);
    const response = (await get('/sitemap.xml', { Content: bucket }, { method: 'POST' }))!;
    expect(response.status).toBe(405);
    expect(response.headers.get('Allow')).toBe('GET, HEAD');
    expect(bucket.keys).toEqual([]);
  });
});

describe('Pages routing config', () => {
  const root = join(__dirname, '..', '..');
  const routes = JSON.parse(readFileSync(join(root, 'src', '_routes.json'), 'utf8')) as { include: string[]; exclude: string[] };

  it('SITEMAP-ROUTES-INCLUDE: _routes.json sends /sitemap.xml and /sitemap-hubs-* to the Worker and does not exclude them', () => {
    expect(routes.include).toContain('/sitemap.xml');
    expect(routes.include).toContain('/sitemap-hubs-*');
    expect(routes.exclude.filter(path => path.includes('sitemap'))).toEqual([]);
  });

  it('SITEMAP-ROUTES-KEEP: the existing includes and privacy/terms/legal-notices excludes are unchanged', () => {
    for (const path of ['/', '/podcast/*', '/news/*', '/tv/*', '/search/*', '/episodes/*', '/unauthorised']) {
      expect(routes.include).toContain(path);
    }
    expect(routes.exclude).toHaveLength(9);
  });

  it('SITEMAP-STATIC-FALLBACK-KEPT: the static sitemap.xml asset stays shipped and robots.txt still references /sitemap.xml', () => {
    const angularJson = readFileSync(join(root, 'angular.json'), 'utf8');
    expect(angularJson).toContain('"src/sitemap.xml"');
    expect(readFileSync(join(root, 'src', 'sitemap.xml'), 'utf8')).toContain('<urlset');
    expect(readFileSync(join(root, 'src', 'robots.txt'), 'utf8')).toMatch(/^Sitemap: https:\/\/cultpodcasts\.com\/sitemap\.xml$/m);
  });

  it('SITEMAP-R2-BINDING: wrangler declares the Content R2 binding on the content bucket in every environment', () => {
    const wrangler = readFileSync(join(root, 'wrangler.jsonc'), 'utf8');
    const bindings = wrangler.match(/"binding": "Content",\s*"bucket_name": "content"/g) ?? [];
    expect(bindings).toHaveLength(3);
  });
});
