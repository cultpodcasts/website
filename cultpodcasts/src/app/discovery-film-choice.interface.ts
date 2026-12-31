/**
 * A curator's answer to "Is this a film?" on a discovery result, sent when the queue is saved: the film to attach it to
 * (RedditPodcastPoster#2058), or that it stays a podcast episode (website#941).
 */
export type DiscoveryFilmChoice = {
  /** Whether the card was already selected before the answer, so Undo can put it back. */
  wasSelected: boolean;
} & ({ id: string; name: string; keepAsPodcast?: never } | { keepAsPodcast: true; id?: never; name?: never });
