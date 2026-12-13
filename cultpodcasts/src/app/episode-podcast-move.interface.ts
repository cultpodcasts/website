/** POST /episode/{podcastId}/{episodeId}/podcast body. Exactly one of targetPodcastId / targetPodcastName. */
export interface EpisodePodcastMoveRequest {
  targetPodcastId?: string;
  targetPodcastName?: string;
}

/** Command outcome (not the episode read model). GET the episode under the target podcast. */
export interface EpisodePodcastMoveResponse {
  targetPodcastId?: string | null;
  targetPodcastName?: string | null;
  episodeId?: string | null;
  sitePath?: string | null;
  error?: string;
  failureIndexing?: boolean;
}

export interface MoveEpisodeToPodcastDialogData {
  podcastId: string;
  podcastName: string;
  episodeId: string;
  episodeTitle: string;
  /** The editor has unsaved changes, which moving discards. */
  hasUnsavedChanges?: boolean;
}

export interface MoveEpisodeToPodcastDialogClose {
  moved: boolean;
  targetPodcastId?: string;
  targetPodcastName?: string;
  episodeId?: string;
  sitePath?: string;
}
