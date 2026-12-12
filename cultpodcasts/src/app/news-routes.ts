import { UrlMatcher, UrlSegment } from "@angular/router";
import { GuidService } from "./guid.service";
import { episodeIdFromRouteQuery } from "./playable-route";
import { environment } from "../environments/environment";

const guids = new GuidService();

/**
 * Whether a news URL segment is a catalogue item id: a full GUID or a short id (22-char, or 23-char with the
 * kind prefix), exactly what the report page accepts (`episodeIdFromRouteQuery`). Everything else is a name.
 *
 * This is the one rule that tells the two 2-segment news shapes apart (RPP #1652):
 *
 * - `/news/{outlet}/{id}`: id-like second segment, a desk report (organisation with no show).
 * - `/news/{outlet}/{show}`: any other second segment, a show hub.
 *
 * A show whose name is itself a valid 22/23-character base64url string (letters, digits, `-`, `_`, no
 * spaces) would read as an id; real show names contain spaces or are far shorter.
 */
export function isNewsItemId(segment: string): boolean {
  return episodeIdFromRouteQuery(guids, segment) !== "";
}

const newsPrefix = "news";

/** `/news/{outlet}/{id}` (desk report): params `slug` (the outlet) and `query` (the id), as the report page reads them. */
export const newsDeskItemMatcher: UrlMatcher = (segments: UrlSegment[]) =>
  segments.length === 3 && segments[0].path === newsPrefix && isNewsItemId(segments[2].path)
    ? { consumed: segments, posParams: { slug: segments[1], query: segments[2] } }
    : null;

/** Whether a segment is a TV episode's kind-prefixed short id (`t` + 22 characters), the kind carried by the id (RPP #1414). */
export function isTvShowEpisodeShortId(segment: string): boolean {
  return guids.parseCatalogueShortId(segment)?.contentKind === "TvShowEpisode";
}

/**
 * `/news/{org}/{name}/{t short id}` (a TV episode of a show the organisation owns, RPP #1414): no literal kind segment, the
 * short id carries the kind. Matches only while `environment.tvShowNewsOrganisation` is on; with it off the URL falls through
 * to `news/:slug/:show/:query` exactly as before. Params follow the TV episode page (`slug` is the TV show), plus `organisation`. A report
 * under a NewsShow has an `n` id and keeps `news/:slug/:show/:query`.
 */
export const newsTvShowEpisodeMatcher: UrlMatcher = (segments: UrlSegment[]) =>
  environment.tvShowNewsOrganisation && segments.length === 4 && segments[0].path === newsPrefix && isTvShowEpisodeShortId(segments[3].path)
    ? { consumed: segments, posParams: { organisation: segments[1], slug: segments[2], query: segments[3] } }
    : null;

/** `/news/{outlet}/{show}` (show hub): params `slug` (the outlet) and `show`. Not matched when `show` is an id. */
export const newsShowHubMatcher: UrlMatcher = (segments: UrlSegment[]) =>
  segments.length === 3 && segments[0].path === newsPrefix && !isNewsItemId(segments[2].path)
    ? { consumed: segments, posParams: { slug: segments[1], show: segments[2] } }
    : null;
