import { HttpClient, HttpContext } from '@angular/common/http';
import { Injectable, WritableSignal } from '@angular/core';
import type { EpisodeUpdateResponse, TweetDeleteFailure } from '@cultpodcasts/contracts';
import { firstValueFrom } from 'rxjs';
import { environment } from '../environments/environment';
import { ApiEpisode } from './api-episode.interface';
import { EpisodePost } from './episode-post.interface';
import { EpisodePublishResponse } from './episode-publish-response.interface';
import { PostEpisodeModel } from './post-episode-model.interface';
import { AUTH_SCOPE } from './auth.interceptor';
import { isNonPodcastPlayableKind } from './catalogue-playable-kind.enum';
import { playablePublishPath } from './playable-publish-path';

/** The podcast a review-page edit-podcast dialog saved (id when the card had one, else its name). */
export interface SavedPodcastRef {
  podcastId?: string;
  podcastName?: string;
}

/**
 * Podcast-episode cards that belong to the saved podcast. News / TV / film rows never match (their parent is
 * not a podcast). Matches on `podcastId` when the dialog knew it, otherwise on the podcast name.
 * Over-matching on the name fallback (a same-named podcast) is harmless by design: a match only triggers a
 * read-only GET whose body is the server's current state, so do not tighten this in a way that misses siblings.
 */
export function isCardOfPodcast(episode: ApiEpisode, podcast: SavedPodcastRef): boolean {
  if (isNonPodcastPlayableKind(episode.contentKind)) {
    return false;
  }
  if (podcast.podcastId) {
    return episode.podcastId === podcast.podcastId;
  }
  return !!podcast.podcastName && episode.podcastName === podcast.podcastName;
}

/**
 * The review page's inline edits (subjects, guests, ignored / removed / tweeted, unBluesky, language) in the
 * playable PATCH shape: same names except the episode `lang` is `language`. Service URLs / images are not sent.
 */
export function toPlayableChanges(changes: EpisodePost): Record<string, unknown> {
  const { lang, urls: _urls, images: _images, services: _services, ...rest } = changes as EpisodePost & Record<string, unknown>;
  const body: Record<string, unknown> = { ...rest };
  if (lang !== undefined) {
    body['language'] = lang;
  }
  return body;
}

/**
 * The outcome of an un-tweet (RPP#1936): the re-read episode (the GET body, the only thing the UI binds) plus the PATCH
 * 202's report of why X could not delete the tweet, when it could not. `tweetPostId` is the stored X post id, if any.
 */
export interface UntweetOutcome {
  episode: ApiEpisode;
  tweetDeleteFailure: TweetDeleteFailure | null;
  tweetPostId: string | null;
}

@Injectable({
  providedIn: 'root'
})
export class EpisodeUpdateService {
  constructor(
    private http: HttpClient
  ) { }

  /** PATCHes a podcast episode; resolves the 202 outcome body (null when empty). It is not the resource: GET it to read state. */
  async updateEpisode(podcastId: string, episodeId: string, changes: EpisodePost): Promise<EpisodeUpdateResponse | null> {
    const episodeEndpoint = new URL(`/episode/${podcastId}/${episodeId}`, environment.api).toString();
    return (await firstValueFrom(
      this.http.patch<EpisodeUpdateResponse | null>(episodeEndpoint, changes, { context: this.curateContext() })
    )) ?? null;
  }

  async fetchEpisode(episodeId: string): Promise<ApiEpisode> {
    const episodeEndpoint = new URL(`/episode/${episodeId}`, environment.api).toString();
    const episode = await firstValueFrom(this.http.get<ApiEpisode>(episodeEndpoint, { context: this.curateContext() }));
    return this.normalizeEpisode(episode);
  }

  /**
   * News / TV / film rows (GET /episode/{id} returns `contentKind` for every kind) PATCH their own route:
   * PATCH /episode only edits podcast episodes.
   */
  playablePatchPath(episode: Pick<ApiEpisode, 'id' | 'contentKind'>): string | null {
    const id = encodeURIComponent(episode.id);
    switch (episode.contentKind) {
      case 'NewsReport':
        return `/newsreport/${id}`;
      case 'TvShowEpisode':
        return `/tvshowepisode/${id}`;
      case 'Film':
        return `/film/${id}`;
      default:
        return null;
    }
  }

  async applyAndRefresh(episode: ApiEpisode, changes: EpisodePost): Promise<ApiEpisode> {
    return (await this.applyAndRefreshWithOutcome(episode, changes)).episode;
  }

  /** PATCH, keep the 202 outcome members, then GET: the returned episode is the GET body, never the PATCH response. */
  private async applyAndRefreshWithOutcome(
    episode: ApiEpisode,
    changes: EpisodePost
  ): Promise<{ episode: ApiEpisode; response: EpisodeUpdateResponse | null }> {
    const playablePath = this.playablePatchPath(episode);
    let response: EpisodeUpdateResponse | null;
    if (playablePath) {
      const endpoint = new URL(playablePath, environment.api).toString();
      response = (await firstValueFrom(
        this.http.patch<EpisodeUpdateResponse | null>(endpoint, toPlayableChanges(changes), { context: this.curateContext() })
      )) ?? null;
    } else {
      const podcastId = episode.podcastId;
      if (!podcastId) {
        throw new Error('Episode podcastId is required for updates.');
      }
      response = await this.updateEpisode(podcastId, episode.id, changes);
    }
    return { episode: await this.fetchEpisode(episode.id), response };
  }

  async removeSubject(episode: ApiEpisode, subject: string): Promise<ApiEpisode> {
    const subjects = (episode.subjects ?? []).filter(x => x !== subject);
    return this.applyAndRefresh(episode, { subjects });
  }

  async removeGuest(episode: ApiEpisode, guestName: string): Promise<ApiEpisode> {
    const guests = this.getGuestNames(episode).filter(x => x !== guestName);
    return this.applyAndRefresh(episode, { guests });
  }

  async addGuest(episode: ApiEpisode, guestName: string): Promise<ApiEpisode> {
    const guests = this.getGuestNames(episode);
    if (guests.includes(guestName)) {
      return episode;
    }
    return this.applyAndRefresh(episode, { guests: [...guests, guestName] });
  }

  async setGuests(episode: ApiEpisode, guests: string[]): Promise<ApiEpisode> {
    return this.applyAndRefresh(episode, { guests });
  }

  async toggleIgnored(episode: ApiEpisode, ignored?: boolean): Promise<ApiEpisode> {
    const next = ignored ?? !episode.ignored;
    const changes: EpisodePost = { ignored: next };
    if (next) {
      changes.removed = false;
    }
    return this.applyAndRefresh(episode, changes);
  }

  async toggleRemoved(episode: ApiEpisode, removed?: boolean): Promise<ApiEpisode> {
    const next = removed ?? !episode.removed;
    const changes: EpisodePost = { removed: next };
    if (next) {
      changes.ignored = false;
    }
    return this.applyAndRefresh(episode, changes);
  }

  async markTweeted(episode: ApiEpisode): Promise<ApiEpisode> {
    return this.applyAndRefresh(episode, { tweeted: true });
  }

  /**
   * Un-tweets (deletes the tweet on X, then clears the flag). When X blocks the delete (quota or an error) the flag
   * stays set and the outcome carries `tweetDeleteFailure` and the stored `tweetPostId` for the manual fallback.
   */
  async untweet(episode: ApiEpisode): Promise<UntweetOutcome> {
    const { episode: refreshed, response } = await this.applyAndRefreshWithOutcome(episode, { tweeted: false });
    return {
      episode: refreshed,
      tweetDeleteFailure: response?.tweetDeleteFailure ?? null,
      tweetPostId: response?.tweetPostId ?? null
    };
  }

  /**
   * Clears the tweeted state and stored post id WITHOUT calling X (RPP#1933). Only for a post the curator already
   * deleted by hand: the hourly auto-poster re-posts a live tweet once the flag is clear.
   */
  async markUnTweeted(episode: ApiEpisode): Promise<ApiEpisode> {
    return this.applyAndRefresh(episode, { markUnTweeted: true });
  }

  /** Attempt auto-tweet via publish; 400 bodies with failedTweetContent enable the manual-tweet dialog. */
  async publishTweet(episode: ApiEpisode): Promise<EpisodePublishResponse> {
    // Kind publish for Film / News / TV; podcast episodes stay on guid-only /episode/publish/:id.
    const endpoint = new URL(
      playablePublishPath(episode.id, episode.contentKind),
      environment.api
    ).toString();
    const body: PostEpisodeModel = { tweet: true };
    try {
      return await firstValueFrom(
        this.http.post<EpisodePublishResponse>(endpoint, body, { context: this.curateContext() })
      );
    } catch (e: unknown) {
      const err = e as { status?: number; error?: EpisodePublishResponse };
      if (err.status === 400 && err.error) {
        return err.error;
      }
      throw e;
    }
  }

  async postBluesky(episode: ApiEpisode): Promise<ApiEpisode> {
    // Kind publish for Film / News / TV; podcast episodes stay on guid-only /episode/publish/:id.
    const endpoint = new URL(
      playablePublishPath(episode.id, episode.contentKind),
      environment.api
    ).toString();
    const body: PostEpisodeModel = { blueskyPost: true };
    const response = await firstValueFrom(
      this.http.post<EpisodePublishResponse>(endpoint, body, { context: this.curateContext() })
    );
    if (!response.blueskyPosted) {
      throw new Error('Bluesky post failed.');
    }
    return this.fetchEpisode(episode.id);
  }

  async unpostBluesky(episode: ApiEpisode): Promise<ApiEpisode> {
    return this.applyAndRefresh(episode, { unBluesky: true });
  }

  async toggleBluesky(episode: ApiEpisode): Promise<ApiEpisode> {
    return episode.bluesky ? this.unpostBluesky(episode) : this.postBluesky(episode);
  }

  getGuestNames(episode: ApiEpisode): string[] {
    if (episode.guests?.length) {
      return [...episode.guests];
    }
    return episode.guestPeople?.map(x => x.name).filter((name): name is string => !!name) ?? [];
  }

  /**
   * After an edit-podcast save, GET every card of that podcast again. The podcast PUT moves episodes that
   * followed the old default language onto the new one server-side (episodes with their own language keep it),
   * so the re-read bodies carry the inherited language flag without a page Refresh. A card whose GET fails is
   * left out (it keeps its current body); the rest still update.
   */
  async fetchPodcastEpisodes(episodes: readonly ApiEpisode[] | undefined, podcast: SavedPodcastRef): Promise<ApiEpisode[]> {
    const ids = [...new Set((episodes ?? []).filter(x => isCardOfPodcast(x, podcast)).map(x => x.id))];
    const results = await Promise.allSettled(ids.map(id => this.fetchEpisode(id)));
    const updated: ApiEpisode[] = [];
    for (const result of results) {
      if (result.status === 'fulfilled') {
        updated.push(result.value);
      } else {
        console.error(result.reason);
      }
    }
    return updated;
  }

  /**
   * Re-read the saved podcast's cards (`fetchPodcastEpisodes`) and bind the GET bodies into `episodes`. Race-safe:
   * a card is only replaced when the list still holds the exact object its GET was started for and the card is
   * not mid-update, so a newer inline edit, a Refresh / reload or a later podcast save is never overwritten by
   * an older read.
   */
  async refreshPodcastCards(
    episodes: WritableSignal<ApiEpisode[] | undefined>,
    podcast: SavedPodcastRef,
    isUpdating: (episodeId: string) => boolean = () => false
  ): Promise<void> {
    try {
      const startedFor = new Set((episodes() ?? []).filter(x => isCardOfPodcast(x, podcast)));
      const fresh = new Map((await this.fetchPodcastEpisodes([...startedFor], podcast)).map(x => [x.id, x]));
      const current = episodes();
      if (!current || fresh.size === 0) {
        return;
      }
      let changed = false;
      const next = current.map(card => {
        const body = fresh.get(card.id);
        if (!body || !startedFor.has(card) || isUpdating(card.id)) {
          return card;
        }
        changed = true;
        return body;
      });
      if (changed) {
        episodes.set(next);
      }
    } catch (e) {
      console.error(e);
    }
  }

  replaceEpisode(episodes: ApiEpisode[] | undefined, updated: ApiEpisode): ApiEpisode[] | undefined {
    if (!episodes) {
      return episodes;
    }
    const index = episodes.findIndex(x => x.id === updated.id);
    if (index < 0) {
      return episodes;
    }
    return episodes.map((episode, i) => i === index ? updated : episode);
  }

  private curateContext(): HttpContext {
    return new HttpContext().set(AUTH_SCOPE, 'curate');
  }

  private normalizeEpisode(episode: ApiEpisode): ApiEpisode {
    return {
      ...episode,
      release: new Date(episode.release)
    };
  }
}
