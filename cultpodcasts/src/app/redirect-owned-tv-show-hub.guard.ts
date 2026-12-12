import { inject, RESPONSE_INIT } from "@angular/core";
import { CanActivateFn, Router } from "@angular/router";
import { firstValueFrom } from "rxjs";
import { environment } from "../environments/environment";
import { owningNewsOrganisation } from "./catalogue-links";
import { ODataService } from "./odata.service";
import { catalogueHubFilter, isUnknownSeriesNameField, normalizePlayableHit } from "./playable-search-hit";
import { SearchResult } from "./search-result.interface";

/**
 * `/tv/{name}` for a TV show a news organisation owns leaves once (301 on the server, replace on the client) for its
 * hub `/news/{org}/{name}` (RPP #1414). The owner is read from the newest episode hit of the show. With
 * `environment.tvShowNewsOrganisation` off nothing is asked and the page renders as before; a failed lookup or a show
 * with no owner stays on `/tv`.
 */
export const redirectOwnedTvShowHub: CanActivateFn = async (route, state) => {
  if (!environment.tvShowNewsOrganisation) {
    return true;
  }
  const name = route.paramMap.get("slug") ?? "";
  if (!name) {
    return true;
  }
  const router = inject(Router);
  const oData = inject(ODataService);
  const responseInit = inject(RESPONSE_INIT, { optional: true });
  let hit: SearchResult | undefined;
  try {
    hit = await newestTvEpisode(oData, name, false).catch((error: unknown) => {
      if (!isUnknownSeriesNameField(error)) {
        throw error;
      }
      return newestTvEpisode(oData, name, true);
    });
  } catch {
    return true;
  }
  const normalized = hit ? normalizePlayableHit(hit) : undefined;
  const organisation = normalized ? owningNewsOrganisation(normalized) : null;
  if (!normalized || !organisation) {
    return true;
  }
  const tail = state.url.search(/[?#]/);
  const target = `/news/${encodeURIComponent(organisation)}/${encodeURIComponent(normalized.podcastName)}${tail < 0 ? "" : state.url.slice(tail)}`;
  if (responseInit) {
    responseInit.status = 301;
    const headers = new Headers(responseInit.headers);
    headers.set("Location", target);
    responseInit.headers = headers;
  }
  return router.parseUrl(target);
};

async function newestTvEpisode(oData: ODataService, name: string, legacyNames: boolean): Promise<SearchResult | undefined> {
  const data = await firstValueFrom(oData.getEntities<SearchResult>(
    new URL("/search", environment.api).toString(),
    {
      search: "",
      filter: catalogueHubFilter(name, "tv", legacyNames),
      searchMode: "any",
      queryType: "simple",
      count: false,
      skip: 0,
      top: 1,
      facets: [],
      orderby: "release desc",
    }
  ));
  return data.entities[0];
}
