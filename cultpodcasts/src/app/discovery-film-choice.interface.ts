/** The film a curator picked for a discovery result, attached when the queue is saved (RedditPodcastPoster#2058). */
export interface DiscoveryFilmChoice {
  id: string;
  name: string;
  /** Whether the card was already selected before the pick, so Undo can put it back. */
  wasSelected: boolean;
}
