# Sitemap served from R2 (website#769, part of RPP#1414)

RedditPodcastPoster publishes a weekly hubs-only sitemap into the R2 `content` bucket (RPP `docs/sitemap.md`, #1771): `sitemap/sitemap.xml` (a `<sitemapindex>`) and `sitemap/sitemap-hubs-{n}.xml` (`<urlset>` chunks), `Content-Type: application/xml`, no `Cache-Control`. The Pages Worker serves them.

## Routing

| Request path | R2 key | Served as |
| --- | --- | --- |
| `/sitemap.xml` | `sitemap/sitemap.xml` | the sitemap index |
| `/sitemap-hubs-{n}.xml` (`n` 1..999999, no leading zero) | `sitemap/sitemap-hubs-{n}.xml` | one chunk |

- `src/_routes.json` `include` lists `/sitemap.xml` and `/sitemap-hubs-*` so the Worker (`server.ts` -> `serveSitemap` in `src/app/sitemap-r2.ts`) sees them. Cloudflare Pages route wildcards only allow `*`, so the Worker applies the strict `^/(sitemap\.xml|sitemap-hubs-[1-9][0-9]{0,5}\.xml)$` match; anything else under that wildcard (for example `/sitemap-hubs-x`) falls through to normal SSR handling. The R2 key is built from the matched file name only: no path traversal and no query or encoding can pick another key.
- The check runs before the KV redirect lookup and SSR, so the Angular app never renders these paths.
- The `loc` values inside the files are absolute (`https://cultpodcasts.com/...`, RPP `content:SitemapSiteOrigin`); the Worker serves bytes unchanged.

## Headers

| Header | Value |
| --- | --- |
| `Content-Type` | `application/xml; charset=utf-8` |
| `Cache-Control` | `public, max-age=3600` (R2; browser/crawler TTL only, there is no edge cache: each fetch is a Worker invocation plus an R2 read), `public, max-age=300` (static fallback), `no-store` (404) |
| `ETag` | the R2 object's `httpEtag`, passed through; a matching `If-None-Match` gets `304` |
| `X-Content-Type-Options` | `nosniff` |
| `X-Sitemap-Source` | `r2` or `static` (which source answered; for debugging) |

`HEAD` returns the same headers without a body (an R2 `head`). Other methods get `405` with `Allow: GET, HEAD`.

## Fail open (never a 5xx)

| Situation | `/sitemap.xml` | `/sitemap-hubs-{n}.xml` |
| --- | --- | --- |
| Object in R2 | R2 object | R2 object |
| Object absent (before the first Sunday run) | static `src/sitemap.xml` asset (via the `ASSETS` binding) | `404` |
| R2 read rejects or throws | static asset | `404` |
| No `Content` binding (local dev, unbound env) | static asset | `404` |

The static `src/sitemap.xml` stays in `angular.json` assets as the fallback; `robots.txt` keeps `Sitemap: https://cultpodcasts.com/sitemap.xml`.

## Binding

`wrangler.jsonc` declares the R2 binding `Content` (bucket `content`, the same binding name and bucket as the Api Worker) at the top level and in the `preview` and `production` environments. The Worker only reads (`get`/`head`), and only under the `sitemap/` prefix. The binding applies with the Pages deploy of the wrangler config; if the project's bindings are dashboard-managed, add `Content` -> `content` by hand under Settings > Bindings > R2 for Production and Preview. Until then the Worker has no binding and serves the static file (fail open).

Post-deploy check (shows which source answered): `curl -sI https://cultpodcasts.com/sitemap.xml` and look for `X-Sitemap-Source: r2` (binding present and the weekly file published) or `static` (binding missing or object not yet published).

RPP `docs/sitemap.md` describes the routes as `/sitemap-*.xml`; the website handles only `/sitemap.xml` and `/sitemap-hubs-{n}.xml`.

Tests: `src/app/sitemap-r2.spec.ts`.
