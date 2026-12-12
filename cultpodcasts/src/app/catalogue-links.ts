import { CatalogueParentKind } from "./catalogue-parent-kind.enum";
import { FILM_TRAILER_CONTENT_KIND } from "./film-trailer";
import { TV_SHOW_TRAILER_CONTENT_KIND } from "./tv-show-trailer";
import { trailerParentId } from "./trailer";
import { YOUTUBE_ALTERNATE_CONTENT_KIND, itemIdFromYouTubeAlternateId } from "./youtube-alternate";
import { GuidService } from "./guid.service";
import { GUID_PATTERN, isGuidText } from "./guid-text";
import { HomepageEpisode } from "./homepage-episode.interface";
import { SearchResult } from "./search-result.interface";
import { environment } from "../environments/environment";

type CatalogueItem = HomepageEpisode | SearchResult;

const shortIds = new GuidService();

/** True when `id` is a canonical 8-4-4-4-12 GUID (any case). */
export function isGuid(id: string | null | undefined): id is string {
  return isGuidText(id);
}

/**
 * Film, TV, and news page ids use the kind-prefixed short id (the same one shares and the
 * moved-kind 301 use), so links land on the page's own URL with no redirect hop.
 * Anything that is not a GUID passes through unchanged.
 */
export function catalogueShortPageId(id: string, contentKind: "Film" | "TvShowEpisode" | "NewsReport"): string {
  return isGuid(id) ? shortIds.toCatalogueShortId(id, contentKind) : id;
}

/**
 * Podcast episode page id: the unprefixed 22-char short id (the s.cultpodcasts.com key, and what
 * the podcast page's GUID URL 301s to). Anything that is not a GUID passes through unchanged.
 */
export function podcastEpisodeShortPageId(id: string): string {
  return id && GUID_PATTERN.test(id) ? shortIds.toBase64(id) : id;
}

export function podcastEpisodePageCommands(podcastName: string, id: string): string[] {
  return ["/podcast", podcastName, podcastEpisodeShortPageId(id)];
}

/**
 * Old `/podcast/{name}/{guid}` links: the short-id URL for the same page, or null when the query
 * is not a full GUID (already a short id, or a podcast search term) or the path is already there.
 * Moved Film, TV, and News ids are handled first by movedKindRedirect.
 */
export function podcastEpisodeShortIdRedirect(currentPath: string, podcastName: string, query: string): string | null {
  if (!podcastName || !query || !GUID_PATTERN.test(query)) {
    return null;
  }
  const target = `/podcast/${encodeURIComponent(podcastName)}/${shortIds.toBase64(query)}`;
  return samePath(currentPath, target) ? null : target;
}

export function filmPageCommands(title: string, id: string): string[] {
  return ["/film", title, catalogueShortPageId(id, "Film")];
}

export function tvShowEpisodePageCommands(show: string, id: string): string[] {
  return ["/tv", show, catalogueShortPageId(id, "TvShowEpisode")];
}

/**
 * News report page (RPP #1652, nested): `/news/{org}/{show}/{short id}` for a report under a NewsShow, else the
 * desk report `/news/{org}/{short id}`. The organisation is always the first segment, so a show name never stands
 * alone (the flat `/news/{show}/{id}` is dropped). Same rule as RPP's `CataloguePlayableSiteLink`, so a card,
 * a share and a social post all land on one canonical URL.
 */
export function newsReportPageCommands(organisation: string, id: string, show?: string | null): string[] {
  const showName = show?.trim();
  return showName
    ? ["/news", organisation, showName, catalogueShortPageId(id, "NewsReport")]
    : ["/news", organisation, catalogueShortPageId(id, "NewsReport")];
}

/** The page of a news report search hit: nested under its NewsShow (`newsShowName`) when it has one. */
export function newsReportItemCommands(item: { id: string; podcastName: string; newsShowName?: string | null }): string[] {
  return newsReportPageCommands(item.podcastName, item.id, item.newsShowName);
}

/** A show hub (`/news/{org}/{show}`): a NewsShow, or a TV show the organisation owns (RPP #1414). */
export function newsShowHubCommands(organisation: string, show: string): string[] {
  return ["/news", organisation, show];
}

/**
 * The news organisation that owns the show of a TV episode hit (RPP #1414): its display name, the first segment of the
 * nested URL. Null unless `environment.tvShowNewsOrganisation` is on, the hit is a TV episode and the hit carries an
 * owner. Everything that builds a TV URL asks this first, so with the flag off every TV URL is the old `/tv/...`.
 */
export function owningNewsOrganisation(
  item: { contentKind?: string | null; podcastName?: string | null; newsOrganisationName?: string | null }
): string | null {
  const organisation = item.newsOrganisationName?.trim();
  return environment.tvShowNewsOrganisation && item.contentKind === "TvShowEpisode" && organisation && item.podcastName?.trim()
    ? organisation
    : null;
}

/** A TV episode of a show a news organisation owns: `/news/{org}/{show}/{t short id}` (RPP #1414). */
export function ownedTvShowEpisodeCommands(organisation: string, show: string, id: string): string[] {
  return ["/news", organisation, show, catalogueShortPageId(id, "TvShowEpisode")];
}

/** Mixed lists choose a card with these paths. Podcast pages do not call this. Null for a film trailer whose film page cannot be built. */
export function cataloguePlayableLink(item: CatalogueItem): string[] | null {
  switch (item.contentKind) {
    case "Film":
      return filmPageCommands(item.episodeTitle, item.id);
    case "TvShowEpisode": {
      const organisation = owningNewsOrganisation(item);
      return organisation
        ? ownedTvShowEpisodeCommands(organisation, item.podcastName, item.id)
        : tvShowEpisodePageCommands(item.podcastName, item.id);
    }
    case "NewsReport":
      return newsReportItemCommands(item);
    case FILM_TRAILER_CONTENT_KIND:
      // A trailer has no page. The film page is the only site link, and it uses the film id,
      // never the synthetic `{filmId}:trailer:{n}` id. Null when the title or film id is missing.
      return filmTrailerPage(item);
    case TV_SHOW_TRAILER_CONTENT_KIND:
      // Same for a TV show trailer: the show's hub is the only site link, never the synthetic `{tvShowId}:trailer:{n}` id.
      return tvShowTrailerPage(item);
    case YOUTUBE_ALTERNATE_CONTENT_KIND:
      // An alternate has no page. The owning item's page is the only site link, and it uses that
      // item's id, never the synthetic `{itemId}:youtube-alternate:{n}` id.
      return youTubeAlternateOwnerPage(item);
    default:
      return podcastEpisodePageCommands(item.podcastName, item.id);
  }
}

/**
 * Share link. Podcast episodes keep the s.cultpodcasts.com short link (its KV key is the
 * unprefixed 22-char id). Film, TV, news, and film trailers link straight to their page with the
 * prefixed short id: the shortener only accepts 22-char keys, so a prefixed short link there is a
 * 404 (same choice as RPP's CataloguePlayableSiteLink for social posts). Null when that page
 * cannot be built (a film trailer with no film title or film id).
 */
export function catalogueShareUrl(item: CatalogueItem, siteOrigin: string, shortner: string): string | null {
  if (
    item.contentKind === "Film" ||
    item.contentKind === "TvShowEpisode" ||
    item.contentKind === "NewsReport" ||
    item.contentKind === FILM_TRAILER_CONTENT_KIND ||
    item.contentKind === TV_SHOW_TRAILER_CONTENT_KIND ||
    item.contentKind === YOUTUBE_ALTERNATE_CONTENT_KIND
  ) {
    return cataloguePageUrl(cataloguePlayableLink(item), siteOrigin);
  }
  return `${shortner}/${shortIds.toBase64(item.id)}`;
}

function cataloguePageUrl(page: string[] | null, siteOrigin: string): string | null {
  if (!page) {
    return null;
  }
  const [root, ...segments] = page;
  // A TV show trailer links to the show hub (`/tv/{name}`), which has no short id; a news report under a show
  // has a show segment (`/news/{org}/{show}/{id}`).
  return new URL(`${root}/${segments.map(encodeURIComponent).join("/")}`, siteOrigin).toString();
}

/**
 * Route for a news report, TV episode or film from its kind, parent name (for a film, the film's own name,
 * which is its page slug) and guid, with the kind-prefixed short id the site links use. Null for podcast
 * episodes and a missing name or id.
 */
export function cataloguePlayableCommands(
  kind: string | null | undefined,
  parentName: string | null | undefined,
  playableId: string | null | undefined
): string[] | null {
  if (!parentName || !playableId) {
    return null;
  }
  switch (kind) {
    case "TvShowEpisode":
      return tvShowEpisodePageCommands(parentName, playableId);
    case "NewsReport":
      return newsReportPageCommands(parentName, playableId);
    case "Film":
      return filmPageCommands(parentName, playableId);
    default:
      return null;
  }
}

/**
 * Review page (/episodes/:ids) row title link. Uses the API's ready-made `path` when present (GET /episode/{id} for
 * every kind, RPP #1063 / Api #179); otherwise the podcast link `/podcast/{name}/{guid}`, or, for a row that has a
 * `contentKind` but no `path`, /news|/tv/{parent}/{short id} and /film/{title}/{short id}.
 */
export function reviewPlayableLink(
  episode: { id: string; title: string; podcastName?: string | null; contentKind?: string | null; path?: string | null; slug?: string | null; parentName?: string | null }
): string | string[] {
  if (episode.path?.startsWith("/")) {
    // Already site-encoded (e.g. /film/One%20Off/…). Callers must `router.parseUrl` it: bound as a plain string,
    // routerLink splits it into segments and encodes them again (%2520).
    return episode.path;
  }
  const parent = episode.parentName ?? episode.podcastName ?? "";
  switch (episode.contentKind) {
    case "Film":
      return filmPageCommands(episode.slug ?? episode.podcastName ?? episode.title, episode.id);
    case "TvShowEpisode":
      return tvShowEpisodePageCommands(parent, episode.id);
    case "NewsReport":
      return newsReportPageCommands(parent, episode.id);
    default:
      // Short id, so the click does not take the GUID 301.
      return podcastEpisodePageCommands(episode.podcastName ?? "", episode.id);
  }
}

/** Review page row parent link: the podcast, outlet or show hub. Null for films (no parent) or no name. */
export function reviewParentLink(
  episode: { podcastName?: string | null; parentName?: string | null; contentKind?: string | null }
): string[] | null {
  const name = episode.parentName ?? episode.podcastName;
  if (!name) {
    return null;
  }
  switch (episode.contentKind) {
    case "Film":
      return null;
    case "TvShowEpisode":
      return ["/tv", name];
    case "NewsReport":
      return ["/news", name];
    default:
      return ["/podcast", name];
  }
}

/** Film has no parent. A film trailer's parent is the film page. TV and news hubs use the parent name. */
export function catalogueParentLink(item: CatalogueItem | undefined): string[] | null {
  if (!item) {
    return null;
  }
  switch (item.contentKind) {
    case "Film":
      return null;
    case FILM_TRAILER_CONTENT_KIND:
      return filmTrailerPage(item);
    case TV_SHOW_TRAILER_CONTENT_KIND:
      return tvShowTrailerPage(item);
    case YOUTUBE_ALTERNATE_CONTENT_KIND:
      return youTubeAlternateParentLink(item);
    case "TvShowEpisode": {
      if (!item.podcastName) {
        return null;
      }
      const organisation = owningNewsOrganisation(item);
      return organisation ? newsShowHubCommands(organisation, item.podcastName) : ["/tv", item.podcastName];
    }
    case "NewsReport":
      // The parent link is labelled with `podcastName` (the organisation), so it stays the organisation hub
      // even for a report under a show. The show hub is reached from the card / page link and the org hub's shows.
      return item.podcastName ? ["/news", item.podcastName] : null;
    default:
      return item.podcastName ? ["/podcast", item.podcastName] : null;
  }
}

/**
 * Film page for a trailer. `podcastName` is the film title (the page slug). The id segment is the film's
 * own short id, parsed out of `{filmId}:trailer:{n}`. Null when the title or film id is missing, so callers
 * do not invent a podcast URL that contains the synthetic id.
 */
function filmTrailerPage(item: CatalogueItem): string[] | null {
  const filmId = trailerParentId(item.id);
  const title = item.podcastName?.trim() ?? "";
  if (!filmId || !title) {
    return null;
  }
  return filmPageCommands(title, filmId);
}

/**
 * TV show hub for a TV show trailer (RPP #1412). `podcastName` is the show name (the hub slug). Null when the name is
 * missing or the id is not `{tvShowId}:trailer:{n}`, so callers do not invent a podcast URL that contains the synthetic id.
 */
function tvShowTrailerPage(item: CatalogueItem): string[] | null {
  const name = item.podcastName?.trim() ?? "";
  if (!trailerParentId(item.id) || !name) {
    return null;
  }
  return ["/tv", name];
}

/**
 * Owning item's page for an "Also on YouTube" card. `podcastName` is the page slug (a film's title, or
 * the show / outlet / podcast name). The id segment is the owner's short id, parsed out of
 * `{itemId}:youtube-alternate:{n}`. Null when the name, owner id or owner kind is missing, so callers
 * do not invent a podcast URL that contains the synthetic id.
 */
function youTubeAlternateOwnerPage(item: CatalogueItem): string[] | null {
  const ownerId = itemIdFromYouTubeAlternateId(item.id);
  const name = item.podcastName?.trim() ?? "";
  if (!ownerId || !name) {
    return null;
  }
  switch (item.ownerContentKind) {
    case "Film":
      return filmPageCommands(name, ownerId);
    case "TvShowEpisode":
      return tvShowEpisodePageCommands(name, ownerId);
    case "NewsReport":
      return newsReportPageCommands(name, ownerId);
    case "Episode":
      return podcastEpisodePageCommands(name, ownerId);
    default:
      return null;
  }
}

/** Parent hub of the owning item. Null for a film (no parent) or a missing name. */
function youTubeAlternateParentLink(item: CatalogueItem): string[] | null {
  const name = item.podcastName?.trim() ?? "";
  if (!name) {
    return null;
  }
  switch (item.ownerContentKind) {
    case "Film":
      return null;
    case "TvShowEpisode":
      return ["/tv", name];
    case "NewsReport":
      return ["/news", name];
    case "Episode":
      return ["/podcast", name];
    default:
      return null;
  }
}

/** Public parent hubs after a podcast→TV/news transfer. Film is not a parent. */
export function catalogueParentHubCommands(
  kind: CatalogueParentKind | string | null | undefined,
  slug: string
): string[] | null {
  if (!slug) {
    return null;
  }
  switch (kind) {
    case CatalogueParentKind.TvShow:
      return ["/tv", slug];
    case CatalogueParentKind.NewsOrganisation:
      return ["/news", slug];
    default:
      return null;
  }
}

export function transferredPodcastKindSnackbarMessage(failureIndexingPlayables?: boolean): string {
  if (failureIndexingPlayables) {
    return "Podcast transferred. Some playables failed to reindex";
  }
  return "Podcast transferred";
}

type TransferredKindClose = {
  transferred?: boolean;
  targetKind?: CatalogueParentKind | string;
  response?: unknown;
};

/** Snackbar + slug-hub navigate for edit-podcast transfer close. Returns true when handled. */
export function applyTransferredPodcastKindClose(
  result: TransferredKindClose | null | undefined,
  slug: string,
  snackBar: { open: (message: string, action?: string, config?: { duration: number }) => unknown },
  router: { navigate: (commands: string[]) => unknown }
): boolean {
  if (!result?.transferred) {
    return false;
  }
  const commands = catalogueParentHubCommands(result.targetKind, slug);
  if (!commands) {
    snackBar.open("Podcast transferred but destination is unknown", "Ok", { duration: 10000 });
    return true;
  }
  const transferResponse = result.response as { failureIndexingPlayables?: boolean } | undefined;
  snackBar.open(
    transferredPodcastKindSnackbarMessage(transferResponse?.failureIndexingPlayables),
    "Ok",
    { duration: 10000 }
  );
  router.navigate(commands);
  return true;
}

/** Series /podcast/{name} after a TV or news transfer. Film has no parent hub. */
export function movedSeriesHubPath(
  currentPath: string,
  seriesName: string,
  contentKind?: string | null
): string | null {
  const root = contentKind === "TvShowEpisode" ? "tv" : contentKind === "NewsReport" ? "news" : null;
  if (!root || !seriesName) {
    return null;
  }
  const target = `/${root}/${encodeURIComponent(seriesName)}`;
  return samePath(currentPath, target) ? null : target;
}

/**
 * A guid stored as Film, TV, or News leaves for that path. An Episode whose search `podcastName` /
 * seriesName no longer matches the URL podcast segment (admin Move to podcast, RPP #1670) 301s to
 * `/podcast/{seriesName}/{sameShortId}`.
 */
export function movedKindRedirect(
  currentPath: string,
  episode: { id: string; contentKind?: string | null; episodeTitle: string; podcastName: string; newsShowName?: string | null; newsOrganisationName?: string | null },
  guids: GuidService
): string | null {
  // A TV episode of a show a news organisation owns lives at /news/{org}/{show}/{t id}, never at /tv (RPP #1414).
  const owner = owningNewsOrganisation(episode);
  if (owner) {
    const ownedPath = `/news/${encodeURIComponent(owner)}/${encodeURIComponent(episode.podcastName.trim())}/${guids.toCatalogueShortId(episode.id, "TvShowEpisode")}`;
    return samePath(currentPath, ownedPath) ? null : ownedPath;
  }
  // A report under a show lives at /news/{org}/{show}/{id}; a desk report at /news/{org}/{id}. So a report seen
  // at /news/{org}/{id} (or under a wrong show) leaves once for its nested page (RPP #1652).
  const slug = episode.contentKind === "Film" ? episode.episodeTitle : episode.podcastName;
  if (!slug) {
    return null;
  }
  const target = guids.movedPlayablePath(
    slug,
    episode.id,
    episode.contentKind,
    episode.contentKind === "NewsReport" ? episode.newsShowName : null
  );
  if (target) {
    return samePath(currentPath, target) ? null : target;
  }
  if (episode.contentKind && episode.contentKind !== "Episode") {
    return null;
  }
  // Podcast→podcast name mismatch (RPP #1670): only rewrite when already on /podcast/…
  // so a Film/TV/News page that falls back to an Episode by id is not yanked away.
  const bare = currentPath.split("#")[0].split("?")[0];
  if (!bare.startsWith("/podcast/") && !bare.startsWith("podcast/")) {
    return null;
  }
  const episodePath = `/podcast/${encodeURIComponent(episode.podcastName.trim())}/${podcastEpisodeShortPageId(episode.id)}`;
  return samePath(currentPath, episodePath) ? null : episodePath;
}

/**
 * Router URLs leave `& @ : $ ,` unescaped while encodeURIComponent escapes them, and decodeURI
 * does not undo those escapes. Compare fully decoded segments so a slug such as "Law & Order"
 * is seen as already on its target and never loops through 301s.
 */
export function samePath(a: string, b: string): boolean {
  return normalisePath(a) === normalisePath(b);
}

function normalisePath(path: string): string {
  const bare = path.split("#")[0].split("?")[0].replace(/\/+$/, "");
  return bare.split("/").map(segment => {
    try {
      return decodeURIComponent(segment);
    } catch {
      return segment;
    }
  }).join("/");
}
