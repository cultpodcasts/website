import { AdditionalYouTubeChannelDto } from './catalogue-parent.interface';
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
    /** Discovery offers an existing film on an exact title match for this podcast's results (RPP #1872). Read model reports it only while true. */
    carriesFilms?: boolean;
    /** Films never offered to this podcast (RPP #1938). Read model omits it when there are none. */
    declinedFilmIds?: string[];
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
    /**
     * Further YouTube channels beside the main channel (RPP #1615). Empty/omit when none.
     * Same shape as news `additionalYouTubeChannels`.
     */
    additionalYouTubeChannels?: AdditionalYouTubeChannelDto[] | null;
    /** Older channel-id-only form; read when `additionalYouTubeChannels` is missing. Never sent on PATCH. */
    additionalYouTubeChannelIds?: string[] | null;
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