/**
 * Podcast PATCH body. Mirrors `Api.Dtos.PodcastChangeRequest`, which is now
 * `[ExportContract]` on RPP #1612 (contracts line 0.2). After that package publishes,
 * replace this hand-written shape with `import type { PodcastChangeRequest } from '@cultpodcasts/contracts'`
 * at call sites (no local alias) — same pattern as `EpisodeDto` / `EpisodeUpdateResponse`.
 */
export interface EditPodcastPost {
    removed?: boolean;
    /** False clears to null on the server (RPP #1606). */
    indexRemoved?: boolean;
    indexAllEpisodes?: boolean;
    bypassShortEpisodeChecking?: boolean;
    alwaysPromoteAsHero?: boolean;
    /** True sets, false clears (RPP #1872). */
    carriesFilms?: boolean;
    /** Replaces the list; empty clears it; omitted leaves it unchanged (RPP #1938). */
    declinedFilmIds?: string[];
    releaseAuthority?: string;
    unsetReleaseAuthority?: boolean;
    primaryPostService?: string;
    unsetPrimaryPostService?: boolean;
    spotifyId?: string;
    appleId?: number | null;
    nullAppleId?: boolean;
    /** Empty string clears. Omitting leaves unchanged (#1605). */
    bbcSoundsBrandPid?: string;
    youTubePublicationDelay?: string;
    skipEnrichingFromYouTube?: boolean;
    twitterHandle?: string;
    blueskyHandle?: string;
    titleRegex?: string;
    descriptionRegex?: string;
    episodeMatchRegex?: string;
    episodeIncludeTitleRegex?: string;
    defaultSubject?: string | null;
    ignoreAllEpisodes?: boolean;
    youTubePlaylistId?: string;
    /**
     * Replaces the podcast's additional YouTube channels (RPP #1615). Send `[]` to clear.
     * Never send together with `additionalYouTubeChannelIds`.
     */
    additionalYouTubeChannels?: { youTubeChannelId: string; youTubePlaylistId?: string | null }[];
    /** `true` clears indexer-owned `youTubeIndexingHints` (force full playlist walk). */
    clearYouTubeIndexingHints?: boolean;
    ignoredAssociatedSubjects?: string[];
    ignoredSubjects?: string[];
    lang?: string;
    knownTerms?: string[];
    minimumDuration?: string | null;
    enrichmentHashTags?: string[] | null;
    hashTag?: string | null;
}
