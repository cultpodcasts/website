import type { IndexPodcastBacklogJobStatusResponse } from '@cultpodcasts/contracts';
import { PodcastIndexDialogResult } from './index-podcast-response.interface';

/** The `Prefer` request header value that opts the backlog confirm into the 202 + job flow (RPP #1668 / Api#388). */
export const PREFER_RESPOND_ASYNC = 'respond-async';

/** How often the dialog GETs `podcast/index/{name}/backlog/status` while the job is Queued or Running. */
export const BACKLOG_JOB_POLL_INTERVAL_MS = 3000;

/** Consecutive status-poll failures (network, 5xx) tolerated before the dialog gives up and shows its error. */
export const BACKLOG_JOB_MAX_POLL_FAILURES = 5;

/** `IndexPodcastBacklogJobStatusResponse.status` values (docs/backlog-confirm-job.md in RedditPodcastPoster). */
export const BacklogJobStatus = {
  Idle: 'Idle',
  Queued: 'Queued',
  Running: 'Running',
  Completed: 'Completed',
  Failed: 'Failed'
} as const;

/** Relative status route, used when the 202 carried no `statusPath`. */
export function backlogStatusPath(podcastName: string): string {
  return `/podcast/index/${encodeURIComponent(podcastName)}/backlog/status`;
}

/** The 202's `statusPath` is relative to the Api root (no leading slash); resolve it as an absolute path. */
export function resolveStatusPath(statusPath: string | null | undefined, podcastName: string): string {
  const path = statusPath?.trim();
  return path ? `/${path.replace(/^\/+/, '')}` : backlogStatusPath(podcastName);
}

/** True once the job will not change again without a new confirm. */
export function isBacklogJobFinished(status: IndexPodcastBacklogJobStatusResponse): boolean {
  return status.status === BacklogJobStatus.Completed
    || status.status === BacklogJobStatus.Failed
    || status.status === BacklogJobStatus.Idle;
}

/** Progress line for the dialog while the job is queued or running. */
export function backlogProgressLabel(status: IndexPodcastBacklogJobStatusResponse | null): string {
  if (!status || status.status === BacklogJobStatus.Queued || status.totalEpisodes <= 0) {
    return 'Waiting for the backlog index to start…';
  }
  return `Indexing the backlog: ${status.processedEpisodes} of ${status.totalEpisodes} episodes processed`;
}

/** Maps a finished job to the dialog result: Completed -> counts, Failed -> resumable failure, Idle -> no job. */
export function backlogJobResult(status: IndexPodcastBacklogJobStatusResponse): PodcastIndexDialogResult {
  const backlogJob = {
    total: status.totalEpisodes,
    processed: status.processedEpisodes,
    saved: status.savedEpisodes
  };
  switch (status.status) {
    case BacklogJobStatus.Completed:
      return { updated: true, backlogJob };
    case BacklogJobStatus.Failed:
      return {
        backlogFailed: true,
        backlogJob,
        ...(typeof status.failureReason === 'string' && status.failureReason.trim().length > 0
          ? { message: status.failureReason }
          : {})
      };
    default:
      return { noBacklogJob: true };
  }
}
