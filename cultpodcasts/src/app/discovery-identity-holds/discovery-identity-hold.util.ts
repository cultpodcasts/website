import { HttpErrorResponse } from '@angular/common/http';
import type { DiscoveryIdentityHoldDto } from '@cultpodcasts/contracts';
import { AmbiguousNameCandidate } from '../ambiguous-name-candidate';
import { additionalYouTubeChannelRows, normaliseAdditionalYouTubeChannels } from '../catalogue-parent-edit';
import { EditPodcastPost } from '../edit-podcast-post.interface';
import { SUPERVISED_CURATOR_ROLE } from '../discovery-supervision/discovery-supervision';
import { Podcast } from '../podcast.interface';

/**
 * Resolve ingests, so the Api answers 403 for a caller who also holds `curate:supervised` (RPP #1703): a supervised
 * curator's Save is held for a supervisor and must not be bypassed here. The UI mirrors that by disabling Resolve.
 * Dismiss writes only the hold, so it stays available.
 */
export function canResolveIdentityHold(roles: readonly string[]): boolean {
  return !roles.includes(SUPERVISED_CURATOR_ROLE);
}

/** The picker rows for a hold: the stored candidate snapshot (id + name), nothing more is known server-side. */
export function holdCandidates(hold: DiscoveryIdentityHoldDto): AmbiguousNameCandidate[] {
  return hold.candidates.map((candidate) => ({ id: candidate.podcastId, name: candidate.name ?? null }));
}

/** The server's choice when it made one and it is still a candidate; otherwise nothing is chosen for the curator. */
export function preselectedPodcastId(hold: DiscoveryIdentityHoldDto): string | null {
  const id = hold.preselectedPodcastId;
  return id && hold.candidates.some((candidate) => candidate.podcastId === id) ? id : null;
}

export type IdentityHoldCommand = 'resolve' | 'dismiss';

export interface IdentityHoldCommandFailure {
  message: string;
  /** The hold is gone or already settled, so the list is fetched again to drop or refresh the card. */
  reloadHolds: boolean;
}

function serverReason(error: HttpErrorResponse): string | undefined {
  const body = error.error;
  if (body && typeof body === 'object') {
    for (const key of ['error', 'message'] as const) {
      const value = (body as Record<string, unknown>)[key];
      if (typeof value === 'string' && value.trim()) {
        return value.trim();
      }
    }
  }
  return typeof body === 'string' && body.trim() ? body.trim() : undefined;
}

/**
 * Curator copy for a refused hold command (RPP #1703). Resolve: 400 not a candidate, 403 supervised, 404 unknown hold,
 * 409 a different podcast was already chosen or the report is not processed, 500 the resubmit failed (hold stays Open).
 * Dismiss: 404 unknown hold, 409 already resolved.
 */
export function identityHoldCommandFailure(command: IdentityHoldCommand, error: unknown): IdentityHoldCommandFailure {
  const status = error instanceof HttpErrorResponse ? error.status : 0;
  const reason = error instanceof HttpErrorResponse ? serverReason(error) : undefined;
  const withReason = (text: string) => (reason ? `${text} (${reason})` : text);
  switch (status) {
    case 400:
      return { message: withReason('That podcast is not one of the candidates for this video. Choose one of the listed podcasts.'), reloadHolds: false };
    case 403:
      return { message: 'Your account cannot resolve holds. A supervisor or curator resolves them.', reloadHolds: false };
    case 404:
      return { message: 'This hold no longer exists: it was settled or expired. The list has been refreshed.', reloadHolds: true };
    case 409:
      return command === 'resolve'
        ? { message: withReason('A different podcast was already chosen for this hold, or its discovery report has not been processed yet. The list has been refreshed.'), reloadHolds: true }
        : { message: withReason('This hold was already resolved, so it cannot be dismissed. The list has been refreshed.'), reloadHolds: true };
    case 500:
      return command === 'resolve'
        ? { message: withReason('Adding the episode failed. The hold is still open: you can try again.'), reloadHolds: false }
        : { message: withReason('The hold could not be dismissed. It is still open: you can try again.'), reloadHolds: false };
    default:
      return { message: `The hold could not be ${command === 'resolve' ? 'resolved' : 'dismissed'}. Check your connection and try again.`, reloadHolds: false };
  }
}

/** Where a playlist id would be stored on a podcast so that the hold's channel resolves on its own. */
export type PlaylistScopePlan =
  | { kind: 'main'; channelId: string; current: string }
  | { kind: 'additional'; channelId: string; current: string }
  | { kind: 'none'; channelId: string };

/**
 * The playlist field that scopes `channelId` on this podcast: its main playlist when the channel is the main channel,
 * else the matching additional-channel row, else nothing (the channel is not on the podcast, so the offer cannot apply).
 */
export function playlistScopePlan(podcast: Podcast, channelId: string): PlaylistScopePlan {
  if (podcast.youTubeChannelId && podcast.youTubeChannelId === channelId) {
    return { kind: 'main', channelId, current: podcast.youTubePlaylistId ?? '' };
  }
  const row = additionalYouTubeChannelRows(podcast).find((r) => r.youTubeChannelId.trim() === channelId);
  if (row) {
    return { kind: 'additional', channelId, current: row.youTubePlaylistId };
  }
  return { kind: 'none', channelId };
}

/** The podcast PATCH that sets the playlist for the planned channel; an additional channel keeps every other row. */
export function playlistScopePatch(podcast: Podcast, plan: PlaylistScopePlan, playlistId: string): EditPodcastPost | null {
  const playlist = playlistId.trim();
  if (!playlist) {
    return null;
  }
  switch (plan.kind) {
    case 'main':
      return { youTubePlaylistId: playlist };
    case 'additional': {
      const rows = additionalYouTubeChannelRows(podcast).map((row) =>
        row.youTubeChannelId.trim() === plan.channelId ? { ...row, youTubePlaylistId: playlist } : row);
      return { additionalYouTubeChannels: normaliseAdditionalYouTubeChannels(rows) as EditPodcastPost['additionalYouTubeChannels'] };
    }
    default:
      return null;
  }
}
