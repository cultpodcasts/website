import type { EpisodeUpdateResponse, NewsReportDto as NewsReportContract } from '@cultpodcasts/contracts';
import { Trailer } from './trailer';
import { Person } from './person.interface';
import { PersonMatch } from './person-match.interface';

/** Curator GET: one additional YouTube upload (RPP #1411). */
export interface YouTubeAlternateDto {
  youTubeId: string;
  url: string | URL;
  image?: string | URL | null;
  title?: string | null;
  channelId?: string | null;
  channelName?: string | null;
  release?: string | Date | null;
  duration?: string | null;
  sourceEpisodeId?: string | null;
}

/**
 * Curator GET body shared by `newsreport/{id}` and `tvshowepisode/{id}` (RPP `PlayableFieldsDto`).
 * Release is a calendar date `yyyy-MM-dd` (or year / UTC DateTimeUtc for film). After
 * `JsonDateInterceptor`, a DateTimeUtc wire value is a `Date`. Duration is `h:mm:ss`. English language is null.
 */
export interface PlayableFieldsDto {
  id: string;
  title: string;
  description: string;
  release?: string | Date | null;
  duration: string;
  explicit: boolean;
  ignored: boolean;
  removed: boolean;
  posted: boolean;
  tweeted: boolean;
  blueskyPosted: boolean;
  subjects: string[];
  searchTerms?: string | null;
  hashTag?: string | null;
  language?: string | null;
  /** Guest person names (null when none). */
  guests?: string[] | null;
  /** Resolved people for `guests` (same as podcast episode GET). */
  guestPeople?: Person[] | null;
  /** People matched from title/description who are not already in `guests`. */
  guestSuggestions?: PersonMatch[] | null;
  services?: Record<string, { url?: string; image?: string; lang?: string }> | null;
  /** Extra YouTube uploads in display order (RPP #1411 / #1526). Omitted when there are none. */
  additionalYouTube?: YouTubeAlternateDto[] | null;
}

/**
 * The news show fields come from the contract (`newsShowId` / `newsShowName`, absent or null for a desk report,
 * RPP #1963); the rest keeps the editor's Date-aware playable shape.
 */
export interface NewsReportDto extends PlayableFieldsDto, Pick<NewsReportContract, 'newsShowId' | 'newsShowName'> {
  newsOrganisationId: string;
  newsOrganisationName?: string | null;
}

export interface TvShowEpisodeDto extends PlayableFieldsDto {
  tvShowId: string;
  tvShowName?: string | null;
  /** Ids only; open-in-new URLs are generated from them. */
  imdbId?: string | null;
  tvdbId?: number | null;
  tmdbId?: number | null;
}

/**
 * Curator GET `film/{id}` (RPP `FilmDto`): a film is a publisher that is also playable, so the GET has the
 * publisher fields (`name`, `publisher`, `defaultSubject`, …) and the playable fields a film has. There is no
 * `title`: the display name is `name`, renamed only by the admin rename screen (`POST film/name/{id}`). The
 * dialog copies `name` into `title` so the shared form can show it read-only. Release wire/editor shapes are
 * `yyyy` (year-only), `yyyy-MM-dd`, or DateTimeUtc; after `JsonDateInterceptor`, a DateTimeUtc value is a
 * `Date` — normalize with `utcCalendarDateText` before binding the form control.
 */
export interface FilmDto extends PlayableFieldsDto {
  name: string;
  /** Network / label / brand attribution. */
  publisher?: string | null;
  defaultSubject?: string | null;
  imdbId?: string | null;
  tmdbId?: number | null;
  /** In display order; omitted when the film has none. */
  trailers?: Trailer[] | null;
  /** Image from the film's identity (TMDB), used when no service has one (RedditPodcastPoster#1430). */
  image?: string | null;
  /**
   * Other titles the film is known by (RedditPodcastPoster#1431). Omitted when never set (TMDB fills it on save while
   * the film has an identity id); `[]` when a curator cleared them.
   */
  alternativeTitles?: string[] | null;
}

/** The `film/{id}` GET wire body (no `title`). */
export type FilmApiDto = Omit<FilmDto, 'title'>;

/** PATCH body (RPP `PlayableFieldsChangeRequest`): omitted = unchanged. */
export interface PlayableFieldsChangeRequest {
  title?: string;
  description?: string;
  release?: string;
  duration?: string;
  posted?: boolean;
  tweeted?: boolean;
  /** Same as tweeted: true marks Bluesky posted; false deletes when posted. */
  blueskyPosted?: boolean;
  /** Backward-compat alias for blueskyPosted: false. */
  unBluesky?: boolean;
  explicit?: boolean;
  ignored?: boolean;
  removed?: boolean;
  subjects?: string[];
  searchTerms?: string;
  /** `''` clears. */
  hashTag?: string;
  guests?: string[];
  /** `''` clears (English). */
  language?: string;
  /**
   * Per key; the server files a URL under the key it resolves to. `{ url: '', image: '' }` removes the key.
   * Same wire as film; Worker OpenAPI documents it on news/TV PATCH via `playableFieldsChangeShape.services`
   * (Api #193 / cultpodcasts-api 2.10.4+). Absolute http(s) only; Azure 400s before apply.
   */
  services?: Record<string, { url?: string; image?: string }>;
  /**
   * Additional YouTube uploads to keep, in display order (RPP #1411 / #1526). Existing entries are identified by
   * `youTubeId`; a new entry is added from a YouTube `url`. Omitted entries are removed; `[]` removes all.
   */
  additionalYouTube?: { youTubeId?: string; url?: string; title?: string; channelName?: string }[];
  /** Additional YouTube ids this editor last saw. Sent with `additionalYouTube`. A 409 when a stored id is missing. */
  expectedAdditionalYouTubeIds?: string[];
  /** Swap this additional YouTube id into the primary YouTube link. */
  promoteYouTubeId?: string;
}

export type NewsReportChangeRequest = PlayableFieldsChangeRequest;

/** TV adds the identity ids: omit = leave; `imdbId: ''`, `tvdbId: 0`, `tmdbId: 0` clear. */
export interface TvShowEpisodeChangeRequest extends PlayableFieldsChangeRequest {
  /** IMDb title id `tt` + 7–10 digits; `''` clears. */
  imdbId?: string;
  /** TheTVDB episode id; `0` clears. */
  tvdbId?: number;
  /** TMDB id; `0` clears. */
  tmdbId?: number;
}

/**
 * PATCH `film/{id}` (RPP `FilmChangeRequest`): the playable fields a film has, `publisher` (`''` clears) and the
 * identity ids (`imdbId`, `tmdbId`). Never `title`: the film PATCH has no title
 * (renames go through the admin rename screen).
 */
export interface FilmChangeRequest extends Omit<PlayableFieldsChangeRequest, 'title'> {
  publisher?: string;
  /** IMDb title id `tt` + 7–10 digits; `''` clears. */
  imdbId?: string;
  /** TMDB movie id; `0` clears. */
  tmdbId?: number;
  /** Replaces the film's other titles; `[]` clears them (and they stay cleared). */
  alternativeTitles?: string[];
  /** Identity image URL; `''` clears (RedditPodcastPoster#1435). */
  image?: string;
  /** The trailers to keep, in order, with optional rename; the rest are removed. */
  trailers?: { id: string; title?: string }[];
  /**
   * Trailer ids this editor last saw. Sent with `trailers`. The server returns 409 when the film has a trailer
   * id that is not in this list, so a stale keep-list cannot delete it.
   */
  expectedTrailerIds?: string[];
}

export interface EditPlayableDialogResponse {
  closed?: boolean;
  noChange?: boolean;
  updated?: boolean;
  /** A news report moved to a TV show or film (RPP #1368); the editor already announced it and navigated. */
  moved?: boolean;
  /** 202 body, same as the episode PATCH. */
  response?: EpisodeUpdateResponse | null;
  /** Parent (outlet / show) name from the GET, for Review links. */
  parentName?: string | null;
}
