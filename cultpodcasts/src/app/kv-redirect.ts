import { GuidService } from "./guid.service";
import { isNewsItemId } from "./news-routes";

/** The `redirects` KV binding, narrowed to what the redirect lookup needs. */
export interface RedirectLookup {
  get(key: string): Promise<string | null>;
}

const podcastPrefix = "/podcast/";
/** A film path: /film/{name}, with an optional id (old links) and optional trailing slash. */
const filmPath = /^\/film\/([^/]+)(?:\/[^/]*)?\/?$/;
/** Exact TV hub path: /tv/{name}, optional trailing slash. Not /tv/{name}/{id}, not /film/. */
const tvHubPath = /^\/tv\/([^/]+)\/?$/;
/** Any news path under an organisation: /news/{org} plus an optional rest (`/{show}`, `/{show}/{id}`, `/{id}`, ...). */
const newsPath = /^\/news\/([^/]+)(\/.*)?$/;
/** A TV item path: /tv/{name}/{id}, optional trailing slash. Only a TV show moved to news redirects these. */
const tvItemPath = /^\/tv\/([^/]+)\/([^/]+)\/?$/;
/**
 * KV value of a TV show that became a NewsShow (RPP #1616 / #1652): `news/{org}/{show}`, the show nested under its
 * organisation. The flat `news/{show}` value written before the nested routes landed is still read during the
 * transition ({@link movedToNewsFlat}).
 */
const movedToNews = /^news\/([^/]+)\/([^/]+)$/;
/**
 * Legacy flat value `news/{show}`. Its target `/news/{show}` is a dead end once the flat show route is dropped
 * (the segment is looked up as an organisation), and the organisation is not in the value, so it cannot be
 * rewritten to the nested hub. It is kept only so the redirect does not vanish before RPP rewrites the KV value
 * to `news/{org}/{show}`, which lands right after the nested-routes website PR merges. Remove with that window.
 */
const movedToNewsFlat = /^news\/([^/]+)$/;

const guids = new GuidService();

/**
 * 301 target for a renamed series, or null.
 * - /podcast/{old}[/…] uses KV key `{old}` and keeps the rest of the path (unchanged behaviour).
 * - /tv/{old} uses KV key `tv/{old}`, written by the admin rename (RPP #1053).
 * - /film/{old}[/{id}] uses KV key `film/{old}` and goes to /film/{new}, so a renamed film keeps its old address.
 * - /news/{old}[/rest] uses KV key `news/{old}` and keeps the rest of the path; a show segment also reads
 *   `newsshow/{old}` (RPP #1414): see {@link renamedNewsRedirect}.
 * - A TV show that became a NewsShow (Panorama, #1616 / #1652) has KV key `tv/{old}` with value `news/{org}/{show}`:
 *   /tv/{old} goes to /news/{org}/{show}, and /tv/{old}/{id} to /news/{org}/{show}/{id}. The TV episode short id
 *   is re-prefixed as a news report id (the playable GUID is preserved by the migration), so the move is one hop.
 *   The legacy flat value `news/{show}` still redirects to the flat `/news/{show}[/{id}]` (see {@link movedToNewsFlat}).
 *   A same-kind rename value (no "/") never redirects item paths, as before.
 */
export async function renamedSeriesRedirect(url: URL, redirects: RedirectLookup): Promise<URL | null> {
  if (url.pathname.startsWith(podcastPrefix)) {
    const podcast = url.pathname.split("/")[2];
    let podcastName: string;
    try {
      podcastName = decodeURIComponent(podcast);
    } catch {
      return null;
    }
    const newPodcastName = await redirects.get(podcastName);
    if (!newPodcastName) {
      return null;
    }
    const targetPath = podcastPrefix + encodeURIComponent(newPodcastName) + url.pathname.substring(podcast.length + podcastPrefix.length);
    const target = new URL(targetPath, new URL("/", url));
    target.search = url.search;
    return target;
  }

  const film = filmPath.exec(url.pathname);
  if (film) {
    const name = decodeName(film[1]);
    const segment = name ? usableRename(name, await safeGet(redirects, `film/${name}`)) : null;
    if (segment === null) {
      return null;
    }
    // The id of an old link is dropped: the new name is the film's address.
    const target = new URL(`/film/${segment}`, new URL("/", url));
    target.search = url.search;
    return target;
  }

  const tvItem = tvItemPath.exec(url.pathname);
  if (tvItem) {
    const name = decodeName(tvItem[1]);
    if (!name) {
      return null;
    }
    return movedToNewsTarget(url, await redirects.get(`tv/${name}`), tvItem[2]);
  }

  const news = newsPath.exec(url.pathname);
  if (news) {
    return renamedNewsRedirect(url, redirects, news[1], news[2] ?? "");
  }

  const hub = tvHubPath.exec(url.pathname);
  if (!hub) {
    return null;
  }
  const name = decodeName(hub[1]);
  if (!name) {
    return null;
  }
  const newName = await redirects.get(`tv/${name}`);
  const moved = movedToNewsTarget(url, newName, null);
  if (moved) {
    return moved;
  }
  if (!newName || newName === name || newName.includes("/")) {
    return null;
  }
  const target = new URL(`/tv/${encodeURIComponent(newName)}`, new URL("/", url));
  target.search = url.search;
  return target;
}

/**
 * /news/{org}[/rest] (RPP #1414). The organisation rename key `news/{old}` redirects every path under it, keeping the
 * rest byte for byte (as podcasts do). When the rest starts with a show segment (not an item id, so a desk report path
 * costs no extra read), the show rename key `newsshow/{old}` (org-independent, bare new name) is read in the same
 * round trip and that segment is rewritten too, in one 301. Reads fail open: an error or a missing binding is "no
 * rename". Never chained beyond one hop.
 */
async function renamedNewsRedirect(url: URL, redirects: RedirectLookup, encodedOrg: string, rest: string): Promise<URL | null> {
  const org = decodeName(encodedOrg);
  if (!org) {
    return null;
  }
  const restSegments = rest.split("/"); // "", show, ...remaining
  // Decoded first, as the router sees the segment: an escaped id is still an id and costs no show read.
  const decodedSecond = restSegments.length > 1 ? decodeName(restSegments[1]) : null;
  const show = decodedSecond !== null && !isNewsItemId(decodedSecond) ? decodedSecond : null;
  const [newOrg, newShow] = await Promise.all([
    safeGet(redirects, `news/${org}`),
    show ? safeGet(redirects, `newsshow/${show}`) : null
  ]);
  const orgSegment = usableRename(org, newOrg);
  const showSegment = usableRename(show, newShow);
  if (orgSegment === null && showSegment === null) {
    return null;
  }
  // `/news/{org}/` has no rest worth keeping: the hub redirect has never kept the trailing slash.
  let tail = rest === "/" ? "" : rest;
  if (showSegment !== null) {
    restSegments[1] = showSegment;
    tail = restSegments.join("/");
  }
  const target = new URL(`/news/${orgSegment ?? encodedOrg}${tail}`, new URL("/", url));
  target.search = url.search;
  return target;
}

/** The encoded replacement segment when a KV value is a usable rename of `name`, else null. */
function usableRename(name: string | null, value: string | null): string | null {
  if (!name || !value || !value.trim() || value === name || value.includes("/")) {
    return null;
  }
  return encodeURIComponent(value);
}

/** KV read that fails open: a rejected read, a synchronous throw or a missing binding is no rename. */
async function safeGet(redirects: RedirectLookup, key: string): Promise<string | null> {
  try {
    return await redirects.get(key);
  } catch {
    return null;
  }
}

/** Decoded, non-blank route segment, or null for a malformed escape or an empty name. */
function decodeName(encoded: string): string | null {
  try {
    const name = decodeURIComponent(encoded);
    return name.trim() ? name : null;
  } catch {
    return null;
  }
}

/**
 * `/tv/{old}[/{id}]` to `/news/{org}/{show}[/{id}]` when the KV value is `news/{org}/{show}`; the legacy flat value
 * `news/{show}` gives `/news/{show}[/{id}]`; otherwise null.
 */
function movedToNewsTarget(url: URL, value: string | null, encodedId: string | null): URL | null {
  const nested = value ? movedToNews.exec(value) : null;
  const flat = !nested && value ? movedToNewsFlat.exec(value) : null;
  const parent = nested
    ? `${encodeURIComponent(nested[1])}/${encodeURIComponent(nested[2])}`
    : flat ? encodeURIComponent(flat[1]) : null;
  if (!parent) {
    return null;
  }
  const id = encodedId === null ? "" : `/${newsReportSegment(encodedId)}`;
  const target = new URL(`/news/${parent}${id}`, new URL("/", url));
  target.search = url.search;
  return target;
}

/** A TV episode short id becomes the news report short id for the same playable; anything else is kept. */
function newsReportSegment(segment: string): string {
  let query: string;
  try {
    query = decodeURIComponent(segment);
  } catch {
    return segment;
  }
  const parsed = guids.parseCatalogueShortId(query);
  return parsed?.contentKind === "TvShowEpisode"
    ? guids.toCatalogueShortId(parsed.id, "NewsReport")
    : segment;
}
