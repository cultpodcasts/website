import { GuidService } from "./guid.service";

/** The `redirects` KV binding, narrowed to what the redirect lookup needs. */
export interface RedirectLookup {
  get(key: string): Promise<string | null>;
}

const podcastPrefix = "/podcast/";
/** Exact hub paths only: /news/{name} or /tv/{name}, optional trailing slash. Not /{hub}/{name}/{id}, not /film/. */
const hubPath = /^\/(news|tv)\/([^/]+)\/?$/;
/** A TV item path: /tv/{name}/{id}, optional trailing slash. Only a TV show moved to news redirects these. */
const tvItemPath = /^\/tv\/([^/]+)\/([^/]+)\/?$/;
/** KV value of a TV show that became a NewsShow (RPP #1616): `news/{new-slug}`. */
const movedToNews = /^news\/([^/]+)$/;

const guids = new GuidService();

/**
 * 301 target for a renamed series, or null.
 * - /podcast/{old}[/…] uses KV key `{old}` and keeps the rest of the path (unchanged behaviour).
 * - /news/{old} and /tv/{old} use KV keys `news/{old}` and `tv/{old}`, written by the admin rename (RPP #1053).
 * - A TV show that became a NewsShow (Panorama, #1616) has KV key `tv/{old}` with value `news/{new}`:
 *   /tv/{old} goes to /news/{new}, and /tv/{old}/{id} to /news/{new}/{id}. The TV episode short id is
 *   re-prefixed as a news report id (the playable GUID is preserved by the migration), so the move is one hop.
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
    const targetPath = podcastPrefix + newPodcastName + url.pathname.substring(podcast.length + podcastPrefix.length);
    return new URL(targetPath, new URL("/", url));
  }

  const tvItem = tvItemPath.exec(url.pathname);
  if (tvItem) {
    const name = decodeName(tvItem[1]);
    if (!name) {
      return null;
    }
    return movedToNewsTarget(url, await redirects.get(`tv/${name}`), tvItem[2]);
  }

  const hub = hubPath.exec(url.pathname);
  if (!hub) {
    return null;
  }
  const [, kind, encodedName] = hub;
  const name = decodeName(encodedName);
  if (!name) {
    return null;
  }
  const newName = await redirects.get(`${kind}/${name}`);
  if (kind === "tv") {
    const moved = movedToNewsTarget(url, newName, null);
    if (moved) {
      return moved;
    }
  }
  if (!newName || newName === name || newName.includes("/")) {
    return null;
  }
  const target = new URL(`/${kind}/${encodeURIComponent(newName)}`, new URL("/", url));
  target.search = url.search;
  return target;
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

/** `/tv/{old}[/{id}]` to `/news/{new}[/{id}]` when the KV value is `news/{new}`; otherwise null. */
function movedToNewsTarget(url: URL, value: string | null, encodedId: string | null): URL | null {
  const newName = value ? movedToNews.exec(value)?.[1] : undefined;
  if (!newName) {
    return null;
  }
  const id = encodedId === null ? "" : `/${newsReportSegment(encodedId)}`;
  const target = new URL(`/news/${encodeURIComponent(newName)}${id}`, new URL("/", url));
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
