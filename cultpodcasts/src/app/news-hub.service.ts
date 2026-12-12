import { inject, Injectable } from "@angular/core";
import { HttpErrorResponse } from "@angular/common/http";
import { firstValueFrom } from "rxjs";
import { environment } from "../environments/environment";
import { ODataService } from "./odata.service";
import { SearchResult } from "./search-result.interface";
import { SearchRequest } from "./search-request.interface";
import { SearchEngine } from "./search-engine.enum";
import {
  isUnknownSearchFieldError,
  isUnknownSeriesNameField,
  catalogueHubFilter,
  newsOrganisationShowReportsFilter,
  newsShowByNameFilter,
  normalizePlayableHit,
} from "./playable-search-hit";

/** A resolved `/news/{outlet}` or `/news/{outlet}/{show}` hub. */
export type NewsShowHub = { kind: "show"; showId: string; showName: string };

/**
 * A TV show a news organisation owns (RPP #1414): `/news/{outlet}/{name}` lists the show's episodes, filtered by the
 * organisation's id (the D1 `newsOrganisationId` facet) as well as the show name.
 */
export type NewsTvShowHub = { kind: "tv-show"; showName: string; organisationId: string };

/**
 * What a news hub URL is: the organisation (`/news/{outlet}`: its shows and desk reports), one of its shows
 * (`/news/{outlet}/{show}`: a NewsShow, else a TV show the organisation owns), a show the organisation does not have,
 * or a lookup that could not be answered.
 * A show that is not in the organisation is never the organisation's hub: the nested URL names a show or nothing.
 */
export type NewsHub =
  | { kind: "organisation" }
  | NewsShowHub
  | NewsTvShowHub
  | { kind: "unknown-show" }
  | { kind: "unavailable" };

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
 * a double space is dropped, the rest of the spaces become `_`, lower-cased. The slug segment of a show (`/news/{outlet}/{slug}`) is this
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

/** What a `/news/{outlet}/{show}` segment may mean as a show slug: the segment itself, or its words re-joined RPP-style. */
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
function showNamed(hits: SearchResult[], slug: string): NewsShowHub | null {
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
 * Routes are nested (RPP #1652): `/news/{outlet}` is the organisation hub and `/news/{outlet}/{show}` one of its
 * shows. A show is only ever looked up inside its organisation; the flat `/news/{show}` form is dropped, so a
 * show's name in the outlet position is an organisation lookup like any other name.
 * The outlet is the organisation's display name, matched exactly and case-sensitively (parity with org hubs; Jon,
 * 2026-12-03: no outlet canonicalisation resolver). Only the show segment is case- and separator-insensitive.
 */
@Injectable({ providedIn: "root" })
export class NewsHubService {
  private readonly oData = inject(ODataService);
  /** False once the exact `newsShowName` filter has been refused with a 400, so later lookups skip it. */
  private exactNameFilter = true;

  /**
   * The hub a news URL names. Never throws.
   *
   * - No `show` (`/news/{outlet}`): the organisation hub, which is `seriesName eq outlet` exactly as before shows
   *   existed. No lookup is made.
   * - A `show` (`/news/{outlet}/{show}`): the show of that organisation the segment names, else
   *   `unknown-show`. Never the organisation hub, and never a show of another organisation
   *   (`/news/ABC/Panorama` is not BBC's Panorama). `unavailable` when search failed and nothing was found.
   *
   * Show resolution mirrors the Api's `resolveNewsShow`, narrowed to the organisation: a full-text probe of
   * `newsShowName` (searchable-only on Azure) in relevance order, then the name or RPP-slug gate
   * ({@link showNamed}; the exact name beats a slug, several different winners are no winner). D1 holds
   * `newsShowName` filterable, so when the probe was served by D1 (or failed, engine unknown) an exact
   * `newsShowName eq` lookup is the second chance; Azure responses never get it (it would be a guaranteed 400).
   * Durable fix: RPP #1651.
   */
  async resolve(organisation: string, show?: string | null): Promise<NewsHub> {
    if (show === undefined || show === null) {
      return { kind: "organisation" };
    }
    const words = newsShowSearchTerms(show);
    if (!organisation || !words) {
      return { kind: "unknown-show" };
    }
    let engine: SearchEngine | undefined;
    let failed = false;
    try {
      const probe = await this.inOrganisation((legacyNames) => this.search(
        request(newsOrganisationShowReportsFilter(organisation, legacyNames), showNameProbeSize, {
          orderby: "",
          text: { search: words, searchFields: "newsShowName" },
        })
      ));
      engine = probe.engine;
      const byText = showNamed(probe.entities, show);
      if (byText) {
        return byText;
      }
    } catch (error) {
      // The full-text lookup is best effort; engine stays unknown.
      failed = !isUnknownSearchFieldError(error);
    }
    if (this.exactNameFilter && engine !== SearchEngine.Azure) {
      try {
        const exact = await this.inOrganisation((legacyNames) => this.search(
          request(newsShowByNameFilter(organisation, show.trim(), legacyNames), 1)
        ));
        const byName = showNamed(exact.entities, show);
        if (byName) {
          return byName;
        }
        failed = false;
      } catch (error) {
        // Only a 400 is the engine refusing the filter; a 5xx or a dropped connection says nothing about it.
        if (error instanceof HttpErrorResponse && error.status === 400) {
          this.exactNameFilter = false;
        } else {
          failed ||= true;
        }
      }
    }
    const owned = await this.ownedTvShow(organisation, show);
    if (owned.hub) {
      return owned.hub;
    }
    return failed || owned.failed ? { kind: "unavailable" } : { kind: "unknown-show" };
  }

  /**
   * The TV show `show` when `organisation` owns it (RPP #1414), asked only after the organisation has no NewsShow of
   * that name (a NewsShow wins a name clash). The owner comes from the show's newest episode hit
   * (`newsOrganisationName`, compared exactly like the outlet segment of every news hub, and `newsOrganisationId`).
   * Nothing is asked while `environment.tvShowNewsOrganisation` is off. Never throws.
   */
  private async ownedTvShow(organisation: string, show: string): Promise<{ hub?: NewsTvShowHub; failed?: boolean }> {
    if (!environment.tvShowNewsOrganisation) {
      return {};
    }
    try {
      const found = await this.inOrganisation((legacyNames) => this.search(
        request(catalogueHubFilter(show.trim(), "tv", legacyNames), 1)
      ));
      const hit = found.entities[0] ? normalizePlayableHit(found.entities[0]) : undefined;
      return hit?.newsOrganisationId && hit.newsOrganisationName?.trim() === organisation
        ? { hub: { kind: "tv-show", showName: hit.podcastName, organisationId: hit.newsOrganisationId } }
        : {};
    } catch {
      return { failed: true };
    }
  }

  /** Runs a search over an organisation's reports on `seriesName`, once more on `podcastName` when the index has no `seriesName`. */
  private async inOrganisation<T>(run: (legacyNames: boolean) => Promise<T>): Promise<T> {
    try {
      return await run(false);
    } catch (error) {
      if (!isUnknownSeriesNameField(error)) {
        throw error;
      }
      return run(true);
    }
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
