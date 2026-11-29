/**
 * POST /episode/{podcastId}/{episodeId}/merge body (RPP #1471).
 * Local until `@cultpodcasts/contracts` ships `EpisodeMergeRequest`.
 */
export interface EpisodeMergeRequest {
  sourceEpisodeIds: string[];
}

/**
 * Command outcome (not the episode read model). GET the target after Accepted.
 * `mergedSourceEpisodeIds` is omitted on failureIndexing 500s (sources kept).
 */
export interface EpisodeMergeResponse {
  targetEpisodeId?: string | null;
  mergedSourceEpisodeIds?: string[] | null;
  error?: string;
  failureIndexing?: boolean;
}

export interface MergeDuplicateEpisodesDialogData {
  podcastId: string;
  /** The path target episode (kept); sources merge into this one. */
  episodeId: string;
  episodeTitle?: string;
  /** The editor has unsaved changes, which a successful merge refresh discards. */
  hasUnsavedChanges?: boolean;
}

export interface MergeDuplicateEpisodesDialogClose {
  merged: boolean;
  targetEpisodeId?: string;
  mergedSourceEpisodeIds?: string[];
}
