import { IndexedEpisode } from "./indexed-rpisode.interface";

export interface IndexPodcastResponse {
    indexedEpisodes?: IndexedEpisode[];
    /** True when a backlog index saved the episodes its preview found instead of walking the catalogue again (RPP #1656 / website#745). */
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
    /**
     * 409 `previewExpired` — the backlog confirm required the preview's hand-off and it had expired (previews are kept
     * for 10 minutes). The curator must count the backlog again before indexing (RPP #1656).
     */
    previewExpired?: boolean;
    /** The Api's own words when present (`previewExpired` 409; TimedOut 504; success usedPreview note; job `failureReason`). */
    message?: string;
    /** Final counts of a backlog-confirm job (RPP #1668): with `updated` when Completed, with `backlogFailed` when Failed. */
    backlogJob?: BacklogJobCounts;
    /** The backlog-confirm job Failed; progress is kept and a new confirm of the same preview resumes it (RPP #1668). */
    backlogFailed?: boolean;
    /** The curator closed the dialog while the job was still running; it continues on the Api. */
    backlogInBackground?: boolean;
    /** The status route found no backlog-confirm job (Idle: never started or its 7-day ttl passed). */
    noBacklogJob?: boolean;
}

/** Counts a backlog-confirm job reports (`IndexPodcastBacklogJobStatusResponse`). */
export interface BacklogJobCounts {
    total: number;
    processed: number;
    saved: number;
}

/**
 * What the backlog confirmation dialog closes with when the curator picks Index backlog. `requirePreview` is true
 * only when the dry run returned `previewExpiresUtc` (a kept hand-off), so the index must use it or answer 409
 * `previewExpired`; it is false when the count was unavailable (index anyway: the function walks for itself).
 */
export interface IndexBacklogConfirmResult {
    requirePreview: boolean;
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
    /** The freshness note (confirm saves exactly these episodes; 10-minute window), present with `previewExpiresUtc`. */
    message?: string;
}
