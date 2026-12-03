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
  newsShowReportsFilter,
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

/** Reports read by the full-text show-name probe: enough for every show whose name shares the slug's words. */
const showNameProbeSize = 50;

function request(filter: string, top: number, text?: { search: string; searchFields: string }): SearchRequest {
  return {
    search: text?.search ?? "",
    filter,
    searchMode: "any",
    queryType: "simple",
    count: false,
    skip: 0,
    top,
    facets: [],
    orderby: "release desc",
    ...(text ? { searchFields: text.searchFields } : {}),
  };
}

/** Case, `-`/`_`/space insensitive form of a show name or slug: `Evening-Brief`, `evening_brief` and `Evening Brief` match. */
function showKey(value: string): string {
  return value.trim().toLowerCase().replace(/[-_\s]+/g, " ");
}

/**
 * The one show among `hits` whose name is the slug (ignoring case and `-`/`_`/space). Null when none matches, or
 * when two different shows match (never guess between them).
 */
function showNamed(hits: SearchResult[], slug: string): NewsHub | null {
  const wanted = showKey(slug);
  const matches = new Map<string, string>();
  for (const hit of hits) {
    const name = hit.newsShowName?.trim();
    if (hit.newsShowId && name && showKey(name) === wanted) {
      matches.set(hit.newsShowId, name);
    }
  }
  if (matches.size !== 1) {
    return null;
  }
  const [showId, showName] = [...matches][0];
  return { kind: "show", showId, showName };
}

/**
 * Reads the NewsShow side of the news hubs from search (RPP #1616 slice 4 fields on `NewsReport` documents).
 * `/news/{slug}` is one route for both hubs. A show wins over an organisation of the same name (as in the Api's
 * `/pagedetails/news/{name}`); anything that is not a show is an organisation, exactly as before shows existed.
 */
@Injectable({ providedIn: "root" })
export class NewsHubService {
  private readonly oData = inject(ODataService);
  /** False once the exact `newsShowName` filter has been refused (Azure holds it searchable-only), so later lookups skip it. */
  private exactNameFilter = true;

  /**
   * Organisation or show. Never throws: search without the show fields (an index that predates them) or any
   * failure resolves to the organisation hub, which is what `/news/{slug}` always was.
   *
   * The slug is a show when a show's name is the slug (ignoring case and `-`/`_`/space, so `/news/panorama`
   * finds `Panorama`). Two lookups, because the engines differ: Azure holds `newsShowName` as a searchable-only
   * field (full-text with `searchFields`), D1 as a filterable one (exact `eq`). RPP's slug rules for names with
   * punctuation are not copied here; the durable fix is a filterable `newsShowSlug` (RPP #1651).
   */
  async resolve(slug: string): Promise<NewsHub> {
    if (!slug) {
      return { kind: "organisation" };
    }
    try {
      const searched = await this.search(request(newsShowReportsFilter(), showNameProbeSize, {
        search: slug.replace(/[-_]+/g, " ").trim(),
        searchFields: "newsShowName",
      }));
      const byText = showNamed(searched, slug);
      if (byText) {
        return byText;
      }
    } catch {
      // The full-text lookup is best effort; the exact name is tried next.
    }
    if (this.exactNameFilter) {
      try {
        const byName = showNamed(await this.search(request(newsShowByNameFilter(slug), 1)), slug);
        if (byName) {
          return byName;
        }
      } catch {
        this.exactNameFilter = false;
      }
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
        return distinctShows(await this.search(
          request(newsOrganisationShowReportsFilter(organisation, legacyNames), organisationShowsSampleSize)
        ));
      } catch (error) {
        if (!legacyNames && isUnknownSeriesNameField(error)) {
          legacyNames = true;
          continue;
        }
        return [];
      }
    }
  }

  private async search(searchRequest: SearchRequest): Promise<SearchResult[]> {
    const data = await firstValueFrom(this.oData.getEntities<SearchResult>(
      new URL("/search", environment.api).toString(),
      searchRequest
    ));
    return data.entities;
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
