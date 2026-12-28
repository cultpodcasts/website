/**
 * Page redirect for an attached podcast episode (website #793, RPP #1409).
 *
 * Attaching an episode (YouTube-alternate of a film / news report / TV episode, film trailer, TV-show trailer)
 * hard-deletes the episode row and its search doc, and RPP re-points the s.cultpodcasts.com short link at the
 * target's site page. The page link `/podcast/{podcast}/{shortId}` would otherwise fall through to the podcast hub
 * (a 200 soft 404). The shortener key IS the page's short id (the unprefixed 22-char id), so asking the shortener
 * where that key now points, without following it, yields the target page.
 *
 * A merged episode (website #896, RPP #1921) is re-pointed the same way, at `/podcast/{name}/{short id}` of the
 * episode it was merged into.
 *
 * Only a same-site item path is ever returned: /film, /tv, /news, or a /podcast episode page with another short id.
 * A live episode's record points at its own `/podcast/...` page (a loop) or a platform URL, and a record is data
 * that must never become an open redirect.
 * Every failure is "no redirect" (the unchanged page).
 */

/** 301 for an attached episode may be undone with the batch (the target changes), so cache it only briefly. */
export const ATTACHED_EPISODE_REDIRECT_CACHE_CONTROL = "public, max-age=300";

/** The slice of `fetch` the lookup needs; the real global `fetch` satisfies it. */
export type ShortLinkFetch = (
  url: string,
  init: { redirect: "manual"; signal: AbortSignal }
) => Promise<{ status: number; headers: { get(name: string): string | null } }>;

export interface AttachedEpisodeRedirectOptions {
  /** Fixed shortener origin (`environment.shortner`), the only host ever requested. */
  shortener: string;
  /** Hosts a same-site absolute Location may carry (the shortener writes `https://cultpodcasts.com/...`). */
  siteHosts: string[];
  fetchShort: ShortLinkFetch;
  /** The lookup is on the page's critical path: a slow shortener must not slow the page. */
  timeoutMs?: number;
}

/** A podcast episode short id: the base64url of a 16-byte GUID is exactly 22 characters. */
const shortIdPattern = /^[A-Za-z0-9_-]{22}$/;
const redirectStatuses = new Set([301, 302, 303, 307, 308]);
const targetRoots = new Set(["film", "tv", "news"]);
const defaultTimeoutMs = 1500;

/**
 * The site path (`/film|tv|news|podcast/...` plus the old link's query string) the short link of `shortId` now redirects to,
 * or null: invalid id, no record, an error, a timeout, a non-redirect, an external or non-item Location.
 */
export async function attachedEpisodeRedirectPath(
  shortId: string,
  search: string,
  options: AttachedEpisodeRedirectOptions
): Promise<string | null> {
  if (!shortIdPattern.test(shortId)) {
    return null;
  }
  const location = await readLocation(`${options.shortener}/${shortId}`, options);
  const path = location ? sitePath(location, shortId, options) : null;
  return path ? routerSafePath(path) + search : null;
}

/**
 * The router reads a bare `(` `)` as an auxiliary outlet and `;` as matrix parameters, so a redirect to a name
 * holding one would land on the wrong page. `encodeURIComponent` (and RPP's copy of it) leaves parentheses bare.
 */
export function routerSafePath(path: string): string {
  return path.replaceAll("(", "%28").replaceAll(")", "%29").replaceAll(";", "%3B");
}

async function readLocation(url: string, options: AttachedEpisodeRedirectOptions): Promise<string | null> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timedOut = new Promise<null>(resolve => {
    timer = setTimeout(() => {
      controller.abort();
      resolve(null);
    }, options.timeoutMs ?? defaultTimeoutMs);
  });
  try {
    const answer = options.fetchShort(url, { redirect: "manual", signal: controller.signal })
      .then(response => redirectStatuses.has(response.status) ? response.headers.get("Location") : null);
    answer.catch(() => null); // a late rejection after the timeout is not unhandled
    return await Promise.race([answer, timedOut]);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** The encoded item path of a same-site Location that is not the page asked for, else null. */
function sitePath(location: string, shortId: string, options: AttachedEpisodeRedirectOptions): string | null {
  let parsed: URL;
  try {
    if (location.startsWith("/") && !location.startsWith("//") && !location.includes("\\")) {
      parsed = new URL(location, "https://site.invalid");
    } else {
      parsed = new URL(location);
      if (parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.port
        || !options.siteHosts.includes(parsed.hostname)) {
        return null;
      }
    }
  } catch {
    return null;
  }
  const segments = parsed.pathname.split("/").slice(1);
  const [root, ...rest] = segments;
  // An item page has a parent segment and an id; a hub, the root or any other path is not a target.
  const isItem = targetRoots.has(root) ? rest.length >= 2 : root === "podcast" && isOtherEpisode(rest, shortId);
  if (!isItem || segments.some(segment => !segment || isDotSegment(segment))) {
    return null;
  }
  return parsed.pathname;
}

/**
 * `{name}/{short id}` of another episode. A live episode's own record ends in its GUID, and the same short id is the
 * page asked for: both would loop.
 */
function isOtherEpisode(rest: string[], shortId: string): boolean {
  return rest.length === 2 && shortIdPattern.test(rest[1]) && rest[1] !== shortId;
}

function isDotSegment(segment: string): boolean {
  return /^(\.|%2e){1,2}$/i.test(segment);
}
