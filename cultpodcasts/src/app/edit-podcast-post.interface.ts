export interface EditPodcastPost {
    removed?: boolean;
    indexAllEpisodes?: boolean;
    bypassShortEpisodeChecking?: boolean;
    alwaysPromoteAsHero?: boolean;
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