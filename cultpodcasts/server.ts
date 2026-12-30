import { renderApplication } from "@angular/platform-server";
import { RESPONSE_INIT } from "@angular/core";
import { KVNamespace, R2Bucket } from '@cloudflare/workers-types';
import bootstrap from "./src/main.server";
import { isAuthClientOnlyPath } from "./src/app/auth-client-only-path";
import { renamedSeriesRedirect } from "./src/app/kv-redirect";
import { ssrRedirectResponse } from "./src/app/ssr-redirect";
import { serveSitemap, SitemapEnv } from "./src/app/sitemap-r2";
import { serveStaticAsset } from "./src/app/static-asset-miss";

interface Env {
	ASSETS: { fetch: typeof fetch };
	redirects: KVNamespace;
	/** R2 `content` bucket (sitemap files, website#769). Optional: unbound in local dev. */
	Content?: R2Bucket;
}

/**
 * Narrows the real bindings to the sitemap handler's surface. Typed (no `as SitemapEnv`), so a change to R2Bucket or the
 * handler's expectations fails the build. The one cast is the R2 body: workers-types and DOM declare different
 * `ReadableStream` types for the same runtime object.
 */
function sitemapEnv(env: Env): SitemapEnv {
	const bucket = env.Content;
	return {
		ASSETS: env.ASSETS,
		Content: bucket && {
			get: async (key: string) => {
				const object = await bucket.get(key);
				return object ? { httpEtag: object.httpEtag, body: object.body as unknown as ReadableStream } : null;
			},
			head: (key: string) => bucket.head(key)
		}
	};
}

// We attach the Cloudflare `fetch()` handler to the global scope
// so that we can export it when we process the Angular output.
// See tools/bundle.mjs
async function workerFetchHandler(request: Request, env: Env) {
	const url = new URL(request.url);

	// Must stay first: sitemap paths never reach the KV redirect lookup or SSR.
	const sitemap = await serveSitemap(request, sitemapEnv(env));
	if (sitemap) {
		return sitemap;
	}

	const asset = await serveStaticAsset(request, env.ASSETS);
	if (asset) {
		return asset;
	}

	console.log("render SSR", url.href);
	const redirectTarget = await renamedSeriesRedirect(url, env.redirects);
	if (redirectTarget) {
		console.log("redirect", url, redirectTarget);
		return Response.redirect(redirectTarget, 301);
	}

	// Bootstrap SSR from the empty CSR shell — NOT prerendered `/` index.html.
	// Fetching `/` returns SSG homepage HTML + ng-state; renderApplication would
	// append a second ng-state and wrong ngh indices, aborting hydration on
	// /content/* (NG0500: expected div, found section) and leaving chrome dead.
	const indexUrl = new URL("/index.csr.html", url);
	const indexResponse = await env.ASSETS.fetch(new Request(indexUrl));
	const document = await indexResponse.text();

	// Auth-gated curator/user pages cannot SSR meaningfully (FakeAuth has no
	// session). Rendering a shell and hydrating it crashes the client
	// (nextSibling/hasAttribute on null) and leaves the page forever loading.
	// Serve the empty app shell and let the browser do CSR after Auth0 restores.
	// Privacy/terms are prerendered (SSG) and excluded in _routes.json so CF Pages
	// serves static HTML — this Worker path must not re-render those URLs.
	// /news/* and /tv/* SSR like /podcast/*: hubs set meta from Api /pagedetails/{news|tv}/{name},
	// report/episode pages from /pagedetails/{name}/{id} (kind-episode-page.ts).
	if (isAuthClientOnlyPath(url.pathname)) {
		console.log("CSR shell (skip SSR)", url.pathname);
		return new Response(document, indexResponse);
	}

	const responseInit: ResponseInit = { headers: new Headers() };
	const content = await renderApplication(bootstrap, {
		document,
		url: url.pathname,
		platformProviders: [
			{ provide: 'url', useValue: url },
			{ provide: RESPONSE_INIT, useValue: responseInit }
		]
	});

	const redirectHeaders = new Headers(responseInit.headers);
	const location = redirectHeaders.get("Location");
	if (location) {
		return ssrRedirectResponse(location, url, responseInit.status ?? 301, redirectHeaders.get("Cache-Control"));
	}

	console.log("rendered SSR");
	return new Response(content, indexResponse);
}

export default {
	fetch: (request: Request, env: Env) => workerFetchHandler(request, env)
};