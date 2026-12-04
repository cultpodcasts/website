import { IndexedEpisode } from "./indexed-rpisode.interface";

export interface IndexPodcastResponse {
    indexedEpisodes?: IndexedEpisode[];
    /** True when a backlog index saved the episodes its preview found instead of walking again (RPP #1656 / website#745). */
    usedPreview?: boolean;
    /** With `usedPreview`: what the run did and did not include. */
    message?: string;
}

/** What the index dialog closes with for a podcast. */
export interface PodcastIndexDialogResult {
    updated?: boolean;
    episodeIds?: string[];
    /** True when the backlog confirm indexed from a kept preview (RPP #1656). */
    usedPreview?: boolean;
    podcastNotAutoIndex?: boolean;
    podcastNotFound?: boolean;
    /** 409 — another curator index is already running for this podcast. */
    alreadyRunning?: boolean;
    /** 504 — on-demand budget cut the walk off (common for full backlog). */
    timedOut?: boolean;
    /** The Api's own words when present (504 TimedOut; success usedPreview note). */
    message?: string;
}

/** The admin dry run of a backlog index: what GET /podcast/index/{name}/backlog/preview answers (RPP #1433 / #1656). */
export interface IndexBacklogPreviewResponse {
    /** Episodes not yet in the catalogue that the backlog index would ingest. */
    newEpisodeCount: number;
    /** How many of those would be ingested as ignored. */
    ignoredEpisodeCount: number;
    /**
     * When the episodes this preview found stop being available to the confirm. The Api sends ISO-8601 UTC and
     * `JsonDateInterceptor` turns it into a `Date`. Absent when the hand-off could not be kept.
     */
    previewExpiresUtc?: Date;
    /** The freshness note (confirm saves exactly these episodes), present with `previewExpiresUtc`. */
    message?: string;
}
