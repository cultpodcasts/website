import { YouTubeIndexingHints } from './youtube-indexing-hints.interface';

export interface Podcast {
    id?: string;
    name?: string;
    removed: boolean;
    /** When true on a removed podcast, hourly Index still includes it (RPP #1606). Null/omit = off. */
    indexRemoved?: boolean | null;
    indexAllEpisodes: boolean;
    bypassShortEpisodeChecking: boolean;
    alwaysPromoteAsHero?: boolean;
    releaseAuthority?: string;
    primaryPostService?: string;
    spotifyId: string;
    appleId?: number | null;
    /**
     * BBC Sounds brand / programme PID. Index enrich fetches
     * `https://podcasts.files.bbci.co.uk/{pid}.rss` and attaches play URLs (#1605).
     */
    bbcSoundsBrandPid?: string | null;
    /**
     * True when any episode under this podcast has `services.bbcSounds` (or legacy `bbc`).
     * Gates URL→PID lookup; absence drives the "Are you sure this is a BBC podcast?" confirm (#734).
     */
    hasBbcSoundsEpisode?: boolean;
    youTubePublicationDelay: string;
    skipEnrichingFromYouTube: boolean;
    twitterHandle: string;
    blueskyHandle: string;
    titleRegex: string;
    descriptionRegex: string;
    episodeMatchRegex: string;
    episodeIncludeTitleRegex: string;
    defaultSubject: string | null | undefined;
    ignoreAllEpisodes: boolean;
    youTubeChannelId: string;
    youTubePlaylistId: string;
    /** Indexer-owned; read-only. Clear via PATCH `clearYouTubeIndexingHints`. */
    youTubeIndexingHints?: YouTubeIndexingHints | null;
    ignoredAssociatedSubjects?: string[];
    ignoredSubjects?: string[];
    lang?: string | null;
    knownTerms?: string[] | undefined;
    minimumDuration?: string | null;
    enrichmentHashTags?: string[] | null;
    hashTag?: string | null;
}