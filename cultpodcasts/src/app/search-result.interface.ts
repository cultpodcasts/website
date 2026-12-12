import type { SearchEngine } from "./search-engine.enum";

export interface SearchResult {
  id: string;
  podcastName: string;
  episodeTitle: string;
  episodeDescription: string;
  /**
   * Which index served this hit (`POST /search` `@search.engine`).
   * Omitted or unknown values are treated as Azure (180-character clamp, no CSS line clamp).
   */
  searchEngine?: SearchEngine;
  release: Date;
  duration: string;
  ids?: import("./episode-ids.interface").EpisodeIds;
  spotifyId?: string;
  appleId?: string;
  podcastAppleId?: string;
  youtubeId?: string;
  bbc?: URL | string;
  internetArchive?: URL | string;
  svc?: string;
  services?: Record<string, { url?: string | URL | null; image?: string | URL | null }>;
  subjects?: string[];
  image?: URL | string;
  /** Non-English IETF tag from the search index when present; null/omitted ≈ English. */
  lang?: string | null;
  contentKind?: string | null;
  /**
   * News report only (RPP #1616 slice 4): id of the NewsShow the report sits under. `seriesName` stays the
   * news organisation; the show hub filters on this id. Absent on desk reports and every other kind.
   */
  newsShowId?: string | null;
  /**
   * TV episode only (RPP #1414): id of the news organisation that owns the show (D1 facet; the Api must return it).
   * Absent for a show with no owner and every other kind.
   */
  newsOrganisationId?: string | null;
  /** TV episode only: that organisation's display name, the first segment of `/news/{org}/{show}` (RPP #1414). */
  newsOrganisationName?: string | null;
  /** News report only: the NewsShow name, the report's show segment (`/news/{seriesName}/{newsShowName}/{id}`, RPP #1652). */
  newsShowName?: string | null;
  /**
   * Owning playable kind for an "Also on YouTube" rail card (`YouTubeAlternate`). Used so
   * catalogue links go to the owner's page, not a podcast URL built from the synthetic id.
   */
  ownerContentKind?: string | null;
  /** Film only: `{duration}|{url}|{title}` per trailer (see film-trailer.ts). */
  trailers?: string[] | null;
  /**
   * Additional YouTube uploads, one `{youTubeId}|{release}|{channelName}` token per upload in display
   * order (see youtube-alternate.ts; RPP #1411). Present on film, TV-episode, news and episode documents.
   */
  youTubeAlternates?: string[] | null;
  /**
   * Film only: other titles the film is known by (original, alternative and translated; RedditPodcastPoster#1431).
   * Searchable, so a search for any of them finds the film.
   */
  alternativeTitles?: string[] | null;
  /** Film or TV-episode IMDb title id (`tt…`); public identity links (RedditPodcastPoster#1437). */
  imdbId?: string | null;
  /** Film TMDB movie id, or a TV episode's TMDB episode id. */
  tmdbId?: number | string | null;
  /** TV episode TheTVDB episode id. */
  tvdbId?: number | string | null;
  /** Parent TV show IMDb title id, denormalised onto episode documents. */
  seriesImdbId?: string | null;
  /** Parent TV show TMDB series id. */
  seriesTmdbId?: number | string | null;
  /** Parent TV show TheTVDB series id. */
  seriesTvdbId?: number | string | null;
}
