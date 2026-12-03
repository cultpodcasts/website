import { inject, Injectable } from "@angular/core";
import { HttpErrorResponse } from "@angular/common/http";
import { firstValueFrom } from "rxjs";
import { environment } from "../environments/environment";
import { ODataService } from "./odata.service";
import { SearchResult } from "./search-result.interface";
import { SearchRequest } from "./search-request.interface";
import { SearchEngine } from "./search-engine.enum";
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

/** Reports read by the full-text show-name probe; matches Api `resolveNewsShow` (`top: 100`). */
const showNameProbeSize = 100;

function request(
  filter: string,
  top: number,
  options: { orderby?: string; text?: { search: string; searchFields: string } } = {}
): SearchRequest {
  return {
    search: options.text?.search ?? "",
    filter,
    searchMode: "any",
    queryType: "simple",
    count: false,
    skip: 0,
    top,
    facets: [],
    orderby: options.orderby ?? "release desc",
    ...(options.text ? { searchFields: options.text.searchFields } : {}),
  };
}

/**
 * The words of a slug as full-text query terms (Api `newsShowSearchTerms`). Punctuation and separators become
 * spaces, so Azure simple-syntax operators never reach the query; an apostrophe between two letters or digits
 * stays (`Don't`). Empty when nothing searchable remains (`---`).
 */
export function newsShowSearchTerms(input: string): string {
  return input
    .replace(/[^\p{L}\p{N}']+/gu, " ")
    .replace(/(?<![\p{L}\p{N}])'+|'+(?![\p{L}\p{N}])/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Port of RPP `FileKeyFactory.GetFileKey(name)` (Api `newsShowNameSlug`): ASCII letters, digits and spaces survive,
 * a double space is dropped, the rest of the spaces become `_`, lower-cased. The `/news/{slug}` of a show is this
 * unless RPP stored another key (a `_2` collision suffix, a key kept after a rename), which this copy cannot know:
 * RPP #1651 (a filterable `newsShowSlug` on the search document) retires it here and in the Api.
 */
export function newsShowNameSlug(name: string): string {
  return name.replace(/[^a-zA-Z0-9 ]/g, "").replaceAll("  ", "").replaceAll(" ", "_").toLowerCase();
}

/** The slug RPP stores for a show: the name's slug, else `id_` + 12 hex digits of its id (no ASCII letter or digit). */
export function newsShowSlug(name: string, id: string): string {
  const slug = newsShowNameSlug(name);
  return /[a-zA-Z0-9]/.test(slug.replace(/(_\d+)+$/, "")) ? slug : `id_${id.replaceAll("-", "").slice(0, 12).toLowerCase()}`;
}

/** What a `/news/{slug}` segment may mean as a show slug: the segment itself, or its words re-joined RPP-style. */
function newsShowSlugInputs(input: string): string[] {
  return [
    ...new Set([input.trim().toLowerCase(), newsShowNameSlug(input), newsShowNameSlug(input.replace(/[-_]+/g, " "))]),
  ].filter((slug) => slug.length > 0);
}

/**
 * The one show among `hits` that the slug names (Api `resolveNewsShow` gate): a show whose name equals the slug
 * (trimmed, case-insensitive) wins, because RPP keeps show names unique case-insensitively; otherwise a show whose
 * RPP slug is one of the slug's forms. Null when none matches, or when several different shows tie.
 */
function showNamed(hits: SearchResult[], slug: string): NewsHub | null {
  const wantedName = slug.trim().toLowerCase();
  const wantedSlugs = newsShowSlugInputs(slug);
  const byName = new Map<string, string>();
  const bySlug = new Map<string, string>();
  for (const hit of hits) {
    const name = hit.newsShowName?.trim();
    if (!hit.newsShowId || !name) {
      continue;
    }
    if (name.toLowerCase() === wantedName) {
      byName.set(hit.newsShowId, name);
    }
    if (wantedSlugs.includes(newsShowSlug(name, hit.newsShowId))) {
      bySlug.set(hit.newsShowId, name);
    }
  }
  const matched = byName.size > 0 ? byName : bySlug;
  if (matched.size !== 1) {
    return null;
  }
  const [showId, showName] = [...matched][0];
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
  /** False once the exact `newsShowName` filter has been refused with a 400, so later lookups skip it. */
  private exactNameFilter = true;

  /**
   * Organisation or show. Never throws: search without the show fields (an index that predates them) or any
   * failure resolves to the organisation hub, which is what `/news/{slug}` always was.
   *
   * Mirrors the Api's `resolveNewsShow`: a full-text probe of `newsShowName` (searchable-only on Azure) in
   * relevance order, then the name or RPP-slug gate ({@link showNamed}). D1 holds `newsShowName` filterable, so
   * when the probe was served by D1 (or failed, engine unknown) an exact `newsShowName eq` lookup is the second
   * chance; Azure responses never get it (it would be a guaranteed 400). Durable fix: RPP #1651.
   */
  async resolve(slug: string): Promise<NewsHub> {
    const words = newsShowSearchTerms(slug);
    if (!words) {
      return { kind: "organisation" };
    }
    let engine: SearchEngine | undefined;
    try {
      const probe = await this.search(request(newsShowReportsFilter(), showNameProbeSize, {
        orderby: "",
        text: { search: words, searchFields: "newsShowName" },
      }));
      engine = probe.engine;
      const byText = showNamed(probe.entities, slug);
      if (byText) {
        return byText;
      }
    } catch {
      // The full-text lookup is best effort; engine stays unknown.
    }
    if (this.exactNameFilter && engine !== SearchEngine.Azure) {
      try {
        const byName = showNamed((await this.search(request(newsShowByNameFilter(slug.trim()), 1))).entities, slug);
        if (byName) {
          return byName;
        }
      } catch (error) {
        // Only a 400 is the engine refusing the filter; a 5xx or a dropped connection says nothing about it.
        if (error instanceof HttpErrorResponse && error.status === 400) {
          this.exactNameFilter = false;
        }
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
        return distinctShows((await this.search(
          request(newsOrganisationShowReportsFilter(organisation, legacyNames), organisationShowsSampleSize)
        )).entities);
      } catch (error) {
        if (!legacyNames && isUnknownSeriesNameField(error)) {
          legacyNames = true;
          continue;
        }
        return [];
      }
    }
  }

  private async search(searchRequest: SearchRequest): Promise<{ entities: SearchResult[]; engine: SearchEngine }> {
    const data = await firstValueFrom(this.oData.getEntities<SearchResult>(
      new URL("/search", environment.api).toString(),
      searchRequest
    ));
    return { entities: data.entities, engine: data.searchEngine };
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
