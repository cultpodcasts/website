import { inject, InjectionToken } from "@angular/core";
import { CanActivateFn, Router } from "@angular/router";
import { RESPONSE_INIT } from "@angular/core";
import { firstValueFrom } from "rxjs";
import { EpisodeService } from "./episode.service";
import { GuidService } from "./guid.service";
import { episodeIdFromRouteQuery } from "./playable-route";
import { movedKindRedirect, movedSeriesHubPath, podcastEpisodeShortIdRedirect } from "./catalogue-links";
import { ODataService } from "./odata.service";
import { environment } from "./../environments/environment";
import { ATTACHED_EPISODE_REDIRECT_CACHE_CONTROL, ShortLinkFetch, attachedEpisodeRedirectPath } from "./attached-episode-redirect";
import { SearchResult } from "./search-result.interface";
import { MOVED_KIND_REDIRECT_CACHE_CONTROL } from "./ssr-redirect";
import { isUnknownSeriesNameField, normalizePlayableHit, transferredSeriesHubFilter } from "./playable-search-hit";

/** Reads the shortener without following its redirect. Overridden in tests; the global `fetch` in the worker. */
export const SHORT_LINK_FETCH = new InjectionToken<ShortLinkFetch>("SHORT_LINK_FETCH", {
  providedIn: "root",
  factory: () => (url, init) => fetch(url, init)
});

/** Hosts the shortener may name in a same-site Location (RPP writes `https://cultpodcasts.com/...`). */
const SITE_HOSTS = ["cultpodcasts.com", "www.cultpodcasts.com"];

/**
 * Old /podcast/ links for a moved Film, TV episode, news report, or transferred series leave before
 * the podcast page renders. A podcast episode opened by its full GUID moves to its short id once
 * (SSR 301, client replace); a lookup failure does not block that canonical move.
 * The GUID path still looks the id up first: an id that moved to Film, TV, or News then takes one
 * 301 straight to its page instead of two (GUID → podcast short id → kind page). Old GUID links
 * are rare, so the extra search call is the cheaper side of that trade.
 */
export const redirectMovedKind: CanActivateFn = async (route, state) => {
  const guids = inject(GuidService);
  const episodes = inject(EpisodeService);
  const router = inject(Router);
  const oData = inject(ODataService);
  const responseInit = inject(RESPONSE_INIT, { optional: true });
  const fetchShort = inject(SHORT_LINK_FETCH);
  const query = route.paramMap.get("query") ?? "";
  const episodeId = episodeIdFromRouteQuery(guids, query);
  const name = route.paramMap.get("podcastName") ?? "";
  let target: string | null = null;
  let episodeGone = false;
  let moved = false;
  try {
    if (episodeId) {
      const found = await playableTarget(episodes, guids, state.url, episodeId, name);
      target = found.target;
      moved = !!target;
      episodeGone = !found.found;
    } else {
      target = await seriesTarget(oData, state.url, name);
    }
  } catch {
    target = null;
    episodeGone = false;
  }
  // Server only (the browser cannot read a redirect it does not follow): the id is in no search doc, so it may be an
  // attached episode whose short link now points at its target page (website #793).
  if (!target && episodeGone && responseInit) {
    target = await attachedEpisodeTarget(fetchShort, guids, state.url, query, episodeId, responseInit);
  }
  target ??= episodeId ? withQueryString(podcastEpisodeShortIdRedirect(state.url, name, query), state.url) : null;
  if (!target) {
    return true;
  }
  if (responseInit) {
    responseInit.status = 301;
    const headers = new Headers(responseInit.headers);
    headers.set("Location", target);
    if (moved) {
      headers.set("Cache-Control", MOVED_KIND_REDIRECT_CACHE_CONTROL);
    }
    responseInit.headers = headers;
  }
  return router.parseUrl(target);
};

/** Keep `?…#…` from the old URL on the canonical podcast episode redirect. */
function withQueryString(target: string | null, currentUrl: string): string | null {
  if (!target) {
    return null;
  }
  const tail = currentUrl.search(/[?#]/);
  return tail < 0 ? target : target + currentUrl.slice(tail);
}

async function playableTarget(
  episodes: EpisodeService,
  guids: GuidService,
  currentPath: string,
  episodeId: string,
  name: string
): Promise<{ found: boolean; target: string | null }> {
  const episode = await episodes.GetEpisodeDetailsFromApi(episodeId, name)
    ?? await episodes.getPlayableById(episodeId);
  return { found: !!episode, target: episode ? movedKindRedirect(currentPath, episode, guids) : null };
}

/**
 * Target page of an attached episode, from its re-pointed short link; also asks the response for a short cache
 * lifetime (the target changes if the batch is undone). Only the unprefixed podcast id is a shortener key.
 */
async function attachedEpisodeTarget(
  fetchShort: ShortLinkFetch,
  guids: GuidService,
  currentPath: string,
  query: string,
  episodeId: string,
  responseInit: ResponseInit
): Promise<string | null> {
  if (guids.parseCatalogueShortId(query)?.contentKind) {
    return null;
  }
  const queryAt = currentPath.indexOf("?");
  const search = queryAt < 0 ? "" : currentPath.slice(queryAt).split("#")[0];
  const path = await attachedEpisodeRedirectPath(guids.toBase64(episodeId), search, {
    shortener: environment.shortner,
    siteHosts: SITE_HOSTS,
    fetchShort
  });
  if (path) {
    const headers = new Headers(responseInit.headers);
    headers.set("Cache-Control", ATTACHED_EPISODE_REDIRECT_CACHE_CONTROL);
    responseInit.headers = headers;
  }
  return path;
}

async function seriesTarget(
  oData: ODataService,
  currentPath: string,
  name: string
): Promise<string | null> {
  if (!name) {
    return null;
  }
  let hit: SearchResult | undefined;
  try {
    hit = await firstSeriesHit(oData, name, false);
  } catch (error) {
    if (!isUnknownSeriesNameField(error)) {
      throw error;
    }
    hit = await firstSeriesHit(oData, name, true);
  }
  if (!hit) {
    return null;
  }
  return movedSeriesHubPath(currentPath, name, normalizePlayableHit(hit).contentKind);
}

async function firstSeriesHit(
  oData: ODataService,
  name: string,
  legacyNames: boolean
): Promise<SearchResult | undefined> {
  const data = await firstValueFrom(oData.getEntities<SearchResult>(
    new URL("/search", environment.api).toString(),
    {
      search: "",
      filter: transferredSeriesHubFilter(name, legacyNames),
      searchMode: "any",
      queryType: "simple",
      count: true,
      skip: 0,
      top: 1,
      facets: [],
      orderby: "release desc",
    }
  ));
  return data.entities[0];
}
