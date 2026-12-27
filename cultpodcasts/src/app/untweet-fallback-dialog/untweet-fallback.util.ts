import type { EpisodeUpdateResponse, TweetDeleteFailure } from '@cultpodcasts/contracts';
import type { ApiEpisode } from '../api-episode.interface';

/** MAT_DIALOG_DATA for the Delete manually / Mark as un-tweeted dialog (RPP#1936). */
export type UntweetFallbackData = {
  episodeId: string;
  tweetDeleteFailure: TweetDeleteFailure;
  /** The stored X post id, or null when none is stored (or it is not a numeric id). */
  tweetPostId: string | null;
};

/** What the dialog closes with: the curator marked the item un-tweeted (and the re-read episode), or dismissed it. */
export type UntweetFallbackResult =
  | { markedUnTweeted: true; episode: ApiEpisode }
  | { closed: true };

/** A numeric id of 1 to 25 digits with no leading zero (so `0` and `000` are not ids). */
const TWEET_ID = /^[1-9]\d{0,24}$/;
const X_HOSTS = new Set(['x.com', 'www.x.com', 'mobile.x.com', 'twitter.com', 'www.twitter.com', 'mobile.twitter.com']);
/** `/<user>/status/<id>`, `/<user>/statuses/<id>` and `/i/web/status/<id>`. */
const STATUS_PATH = /^\/(?:[^/]+|i\/web)\/status(?:es)?\/([1-9]\d{0,24})(?:\/.*)?$/;

/**
 * Normalises a pasted tweet reference to its numeric id: a digits-only id, or a status URL on x.com / twitter.com
 * (scheme optional). Anything else, including any other host, is null. Callers build the link from the id with
 * {@link xStatusDeleteUrl}, so a pasted URL is never navigated to as-is.
 */
export function parseTweetReference(input: string | null | undefined): string | null {
  const text = input?.trim() ?? '';
  if (!text) {
    return null;
  }
  if (TWEET_ID.test(text)) {
    return text;
  }
  // A scheme other than http(s) is refused; `host:port/...` without a scheme is not a scheme.
  if (/^[a-z][a-z0-9+.-]*:/i.test(text) && !/^https?:\/\//i.test(text) && !/^[^/:]+:\d+(\/|$)/.test(text)) {
    return null;
  }
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  if (url.username || url.password || !X_HOSTS.has(url.hostname.toLowerCase())) {
    return null;
  }
  return STATUS_PATH.exec(url.pathname)?.[1] ?? null;
}

/** The X web page for a post id, where the curator deletes it by hand. The id must come from {@link parseTweetReference}. */
export function xStatusDeleteUrl(postId: string): string {
  return `https://x.com/i/web/status/${postId}`;
}

/**
 * The dialog data for a PATCH 202 body that reports the tweet could not be deleted, or null when it did not
 * (no failure member: a delete that worked, no tweet delete attempted, or an older empty 202).
 */
export function untweetFallbackDataFrom(
  episodeId: string,
  response: Partial<EpisodeUpdateResponse> | null | undefined
): UntweetFallbackData | null {
  const failure = response?.tweetDeleteFailure;
  if (!failure) {
    return null;
  }
  const id = response.tweetPostId ?? null;
  return { episodeId, tweetDeleteFailure: failure, tweetPostId: id && TWEET_ID.test(id) ? id : null };
}

/**
 * The same body once the curator deleted the tweet by hand and marked the item un-tweeted: the tweet failure members
 * are dropped (and the delete outcome cleared) so the caller's snack does not report a failure that is resolved.
 */
export function withoutTweetDeleteOutcome(response: EpisodeUpdateResponse): EpisodeUpdateResponse {
  // `noChange` goes too: marking the item un-tweeted changed it, whatever the first save said.
  const { tweetDeleteFailure: _failure, tweetPostId: _postId, noChange: _noChange, ...rest } =
    response as EpisodeUpdateResponse & { noChange?: boolean };
  return { ...rest, tweetDeleted: null };
}
