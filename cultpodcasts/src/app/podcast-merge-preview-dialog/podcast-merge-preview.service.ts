import { HttpClient, HttpContext } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { environment } from '../../environments/environment';
import { AUTH_SCOPE } from '../auth.interceptor';

/** Local copies of the RPP #2037 DTOs; switch to `@cultpodcasts/contracts` once it carries them. */
export type PodcastMergeAction = 'Move' | 'Merge' | 'Conflict' | 'LeftBehind';

export type PodcastMergeReason =
  | 'Removed'
  | 'HeldForApproval'
  | 'SeveralMatches'
  | 'TargetRemoved'
  | 'TargetHeldForApproval'
  | 'DifferentSpotifyId'
  | 'DifferentAppleId'
  | 'DifferentYouTubeId'
  | 'SameTargetAsAnother';

export interface PodcastMergePreviewEpisode {
  episodeId: string;
  title: string;
  release: string;
  action: PodcastMergeAction;
  reason?: PodcastMergeReason | null;
  targetEpisodeId?: string | null;
  targetTitle?: string | null;
  hasPostState: boolean;
}

export interface PodcastMergeDifference {
  field: string;
  source?: string | null;
  target?: string | null;
}

export interface PodcastMergePreview {
  targetPodcastId: string;
  targetPodcastName: string;
  sourcePodcastId: string;
  sourcePodcastName: string;
  episodes: PodcastMergePreviewEpisode[];
  differences: PodcastMergeDifference[];
}

/** Admin query `GET /podcast/{targetId}/merge-preview?sourceId=` (RPP #1921). It changes nothing. */
@Injectable({ providedIn: 'root' })
export class PodcastMergePreviewService {
  private readonly http = inject(HttpClient);

  get(targetId: string, sourceId: string) {
    const url = new URL(`/podcast/${encodeURIComponent(targetId)}/merge-preview`, environment.api);
    url.searchParams.set('sourceId', sourceId);
    return this.http.get<PodcastMergePreview>(url.toString(), {
      context: new HttpContext().set(AUTH_SCOPE, 'admin')
    });
  }
}
