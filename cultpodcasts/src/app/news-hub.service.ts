import { inject, Injectable } from "@angular/core";
import { firstValueFrom } from "rxjs";
import { environment } from "../environments/environment";
import { ODataService } from "./odata.service";
import { SearchResult } from "./search-result.interface";
import { SearchRequest } from "./search-request.interface";
import {
  isUnknownSeriesNameField,
  newsOrganisationShowReportsFilter,
  newsShowByNameFilter,
} from "./playable-search-hit";

/** What a `/news/{slug}` hub is: a news organisation (shows + desk reports) or one NewsShow. */
export type NewsHub =
  | { kind: "organisation" }
  | { kind: "show"; showId: string; showName: string };

export interface NewsOrganisationShow {
  id: string;
  name: string;
}

/** Newest show reports read to find an organisation's shows (one page of the search). */
export const organisationShowsSampleSize = 100;

function request(filter: string, top: number): SearchRequest {
  return {
    search: "",
    filter,
    searchMode: "any",
    queryType: "simple",
    count: false,
    skip: 0,
    top,
    facets: [],
    orderby: "release desc",
  };
}

/**
 * Reads the NewsShow side of the news hubs from search (RPP #1616 slice 4 fields on `NewsReport` documents).
 * `/news/{slug}` is one route for both hubs. Organisation and show keys are globally unique (`newsshow-`
 * file keys share the organisation namespace), so a report whose `newsShowName` is the slug means the slug
 * is a show; anything else is an organisation, exactly as before shows existed.
 */
@Injectable({ providedIn: "root" })
export class NewsHubService {
  private readonly oData = inject(ODataService);

  /**
   * Organisation or show. Never throws: search without the show fields (an index that predates them) or any
   * failure resolves to the organisation hub, which is what `/news/{slug}` always was.
   */
  async resolve(slug: string): Promise<NewsHub> {
    if (!slug) {
      return { kind: "organisation" };
    }
    try {
      const data = await firstValueFrom(this.oData.getEntities<SearchResult>(
        new URL("/search", environment.api).toString(),
        request(newsShowByNameFilter(slug), 1)
      ));
      const hit = data.entities[0];
      if (hit?.newsShowId) {
        return { kind: "show", showId: hit.newsShowId, showName: hit.newsShowName?.trim() || slug };
      }
    } catch {
      // Fall through to the organisation hub.
    }
    return { kind: "organisation" };
  }

  /**
   * The shows under an organisation, newest report first, read from the newest
   * {@link organisationShowsSampleSize} reports that sit under a show. An organisation with more show
   * reports than that can omit a show whose reports are all older. Empty on any failure.
   */
  async organisationShows(organisation: string): Promise<NewsOrganisationShow[]> {
    if (!organisation) {
      return [];
    }
    let legacyNames = false;
    for (;;) {
      try {
        const data = await firstValueFrom(this.oData.getEntities<SearchResult>(
          new URL("/search", environment.api).toString(),
          request(newsOrganisationShowReportsFilter(organisation, legacyNames), organisationShowsSampleSize)
        ));
        return distinctShows(data.entities);
      } catch (error) {
        if (!legacyNames && isUnknownSeriesNameField(error)) {
          legacyNames = true;
          continue;
        }
        return [];
      }
    }
  }
}

function distinctShows(hits: SearchResult[]): NewsOrganisationShow[] {
  const seen = new Set<string>();
  const shows: NewsOrganisationShow[] = [];
  for (const hit of hits) {
    const name = hit.newsShowName?.trim();
    if (!hit.newsShowId || !name || seen.has(hit.newsShowId)) {
      continue;
    }
    seen.add(hit.newsShowId);
    shows.push({ id: hit.newsShowId, name });
  }
  return shows;
}
