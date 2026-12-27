import type { EpisodeUpdateResponse } from '@cultpodcasts/contracts';
import { EditEpisodeDialogResponse } from './edit-episode-dialog-response.interface';

/**
 * The delete flags of a 202 body. Azure writes every key (`EpisodeUpdateResponse`), but these helpers still accept a
 * body without them (an empty or older 202) and treat a missing flag like null: no delete was attempted.
 */
type SocialRetractFlags = Partial<Pick<EpisodeUpdateResponse, 'tweetDeleted' | 'blueskyPostDeleted'>>;

/** True when the API reported a social delete was requested but did not succeed. */
export function socialRetractFailed(
  response?: SocialRetractFlags | null
): boolean {
  return response?.tweetDeleted === false || response?.blueskyPostDeleted === false;
}

/**
 * Curator-facing snack when tweet/Bluesky delete failed and the posted flag was left set.
 * Null when there was no retract failure.
 */
export function socialRetractFailureMessage(
  response?: SocialRetractFlags | null
): string | null {
  if (!response) {
    return null;
  }
  const blueskyFailed = response.blueskyPostDeleted === false;
  const tweetFailed = response.tweetDeleted === false;
  if (blueskyFailed && tweetFailed) {
    return 'Could not delete Bluesky post or tweet — posted flags left unchanged';
  }
  if (blueskyFailed) {
    return 'Could not delete Bluesky post — Bluesky posted flag left unchanged';
  }
  if (tweetFailed) {
    return 'Could not delete tweet — Tweeted flag left unchanged';
  }
  return null;
}

/**
 * True when the 202 of an edit says it changed nothing (RPP#1937 D10). The property is left out otherwise, and is not in
 * the published contracts yet.
 */
export function serverSaidNothingChanged(response?: object | null): boolean {
  return (response as { noChange?: unknown } | null | undefined)?.noChange === true;
}

/** Review / bookmarks snack after Edit Episode closes. */
export function episodeEditResultMessage(
  result: EditEpisodeDialogResponse | null | undefined
): string | null {
  if (result?.updated) {
    return socialRetractFailureMessage(result.response)
      ?? (serverSaidNothingChanged(result.response) ? 'Nothing changed' : 'Episode updated');
  }
  if (result?.noChange) {
    return 'No change';
  }
  return null;
}
