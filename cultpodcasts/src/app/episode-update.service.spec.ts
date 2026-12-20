import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { environment } from '../environments/environment';
import { ApiEpisode } from './api-episode.interface';
import { EpisodeUpdateService, isCardOfPodcast, toPlayableChanges } from './episode-update.service';

const id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const podcastId = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const api = (path: string) => new URL(path, environment.api).toString();

function row(contentKind?: string): ApiEpisode {
  return {
    id, title: 'Synthetic', description: '', posted: false, tweeted: false, ignored: false, removed: false,
    explicit: false, release: new Date('2026-01-02T00:00:00Z'), duration: '0:06:30', podcastId, contentKind
  } as ApiEpisode;
}

describe('EpisodeUpdateService review-page routing', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), provideHttpClient(), provideHttpClientTesting()]
    });
  });

  afterEach(() => TestBed.inject(HttpTestingController).verify());

  async function patchFor(contentKind: string | undefined, expectedPath: string, expectedBody: unknown) {
    const service = TestBed.inject(EpisodeUpdateService);
    const http = TestBed.inject(HttpTestingController);
    const done = service.toggleRemoved(row(contentKind), true);
    await Promise.resolve();
    const patch = http.expectOne((r) => r.method === 'PATCH');
    expect(patch.request.url).toBe(api(expectedPath));
    expect(patch.request.body).toEqual(expectedBody);
    patch.flush(null, { status: 202, statusText: 'Accepted' });
    let refresh = http.match(api(`/episode/${id}`));
    for (let i = 0; i < 10 && refresh.length === 0; i++) {
      await Promise.resolve();
      refresh = http.match(api(`/episode/${id}`));
    }
    expect(refresh).toHaveLength(1);
    refresh[0].flush(row(contentKind));
    expect((await done).id).toBe(id);
  }

  it('PATCHes news reports, TV episodes and films on their own routes', async () => {
    await patchFor('NewsReport', `/newsreport/${id}`, { removed: true, ignored: false });
    await patchFor('TvShowEpisode', `/tvshowepisode/${id}`, { removed: true, ignored: false });
    await patchFor('Film', `/film/${id}`, { removed: true, ignored: false });
  });

  it('keeps PATCH /episode/{podcastId}/{id} for podcast episodes and rows without a contentKind', async () => {
    await patchFor(undefined, `/episode/${podcastId}/${id}`, { removed: true, ignored: false });
    await patchFor('Episode', `/episode/${podcastId}/${id}`, { removed: true, ignored: false });
  });

  it('maps episode lang to playable language and drops service links', () => {
    expect(toPlayableChanges({ lang: 'fr', subjects: ['A'], urls: {}, images: {}, unBluesky: true }))
      .toEqual({ language: 'fr', subjects: ['A'], unBluesky: true });
  });
});

describe('EpisodeUpdateService kind-aware publish', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), provideHttpClient(), provideHttpClientTesting()]
    });
  });

  afterEach(() => TestBed.inject(HttpTestingController).verify());

  async function publishTweetFor(contentKind: string | undefined, expectedPath: string) {
    const service = TestBed.inject(EpisodeUpdateService);
    const http = TestBed.inject(HttpTestingController);
    const specimen = row(contentKind);
    const done = service.publishTweet(specimen);
    await Promise.resolve();
    const req = http.expectOne((r) => r.method === 'POST' && r.url === api(expectedPath));
    expect(req.request.url).not.toContain(`/${podcastId}/`);
    expect(req.request.body).toEqual({ tweet: true });
    req.flush({ tweeted: true });
    expect((await done).tweeted).toBe(true);
  }

  it('publishTweet POSTs kind publish routes for Film / News / TV and guid-only for podcast Episode', async () => {
    await publishTweetFor('Film', `/film/${id}/publish`);
    await publishTweetFor('NewsReport', `/newsreport/${id}/publish`);
    await publishTweetFor('TvShowEpisode', `/tvshowepisode/${id}/publish`);
    await publishTweetFor('Episode', `/episode/publish/${id}`);
  });

  it('postBluesky POSTs /film/{id}/publish then GETs /episode/{id} for a Film specimen', async () => {
    const service = TestBed.inject(EpisodeUpdateService);
    const http = TestBed.inject(HttpTestingController);
    const film = row('Film');

    const done = service.postBluesky(film);
    await Promise.resolve();
    const post = http.expectOne((r) => r.method === 'POST' && r.url === api(`/film/${id}/publish`));
    expect(post.request.url).not.toContain(`/${podcastId}/`);
    expect(post.request.body).toEqual({ blueskyPost: true });
    post.flush({ blueskyPosted: true });

    let refresh = http.match(api(`/episode/${id}`));
    for (let i = 0; i < 10 && refresh.length === 0; i++) {
      await Promise.resolve();
      refresh = http.match(api(`/episode/${id}`));
    }
    expect(refresh).toHaveLength(1);
    expect(refresh[0].request.method).toBe('GET');
    refresh[0].flush({ ...film, bluesky: true });
    expect((await done).bluesky).toBe(true);
  });
});

describe('EpisodeUpdateService podcast-save card refresh', () => {
  const pod = '66666666-6666-4666-8666-666666666666';
  const card = (cid: string, extra: Partial<ApiEpisode> = {}): ApiEpisode => ({
    id: cid, title: 'Synthetic', description: '', posted: false, tweeted: false, ignored: false, removed: false,
    explicit: false, release: new Date('2026-01-02T00:00:00Z'), duration: '0:09:18', subjects: [],
    podcastId: pod, podcastName: 'Synthetic Pod', ...extra
  } as ApiEpisode);

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), provideHttpClient(), provideHttpClientTesting()]
    });
  });

  afterEach(() => TestBed.inject(HttpTestingController).verify());

  it('isCardOfPodcast matches by id, falls back to name, and never matches news / TV / film rows', () => {
    expect(isCardOfPodcast(card('a'), { podcastId: pod })).toBe(true);
    expect(isCardOfPodcast(card('a', { podcastId: 'other' }), { podcastId: pod, podcastName: 'Synthetic Pod' })).toBe(false);
    expect(isCardOfPodcast(card('a', { podcastId: undefined }), { podcastName: 'Synthetic Pod' })).toBe(true);
    expect(isCardOfPodcast(card('a'), { podcastName: 'Other' })).toBe(false);
    expect(isCardOfPodcast(card('a'), {})).toBe(false);
    expect(isCardOfPodcast(card('a', { contentKind: 'NewsReport' }), { podcastId: pod })).toBe(false);
    expect(isCardOfPodcast(card('a', { contentKind: 'Episode' }), { podcastId: pod })).toBe(true);
  });

  it('fetchPodcastEpisodes GETs each matching card once and returns the re-read bodies', async () => {
    const service = TestBed.inject(EpisodeUpdateService);
    const http = TestBed.inject(HttpTestingController);
    const cards = [card('a'), card('b', { podcastId: 'other' }), card('a'), card('c', { contentKind: 'Film' })];
    const done = service.fetchPodcastEpisodes(cards, { podcastId: pod });
    await Promise.resolve();
    const reqs = http.match(() => true);
    expect(reqs.map(r => r.request.url)).toEqual([api('/episode/a')]);
    expect(reqs[0].request.method).toBe('GET');
    reqs[0].flush({ ...card('a'), lang: 'hi', release: '2026-01-02T00:00:00Z' });
    const updated = await done;
    expect(updated.map(x => x.lang)).toEqual(['hi']);
    expect(updated[0].release).toBeInstanceOf(Date);
  });

  it('refreshPodcastCards binds the GET bodies of that podcast\'s cards and leaves the others', async () => {
    const service = TestBed.inject(EpisodeUpdateService);
    const http = TestBed.inject(HttpTestingController);
    const other = card('b', { podcastId: 'other' });
    const episodes = signal<ApiEpisode[] | undefined>([card('a'), other]);
    const done = service.refreshPodcastCards(episodes, { podcastId: pod });
    await Promise.resolve();
    http.expectOne(api('/episode/a')).flush({ ...card('a'), lang: 'hi' });
    await done;
    expect(episodes()!.map(x => [x.id, x.lang])).toEqual([['a', 'hi'], ['b', undefined]]);
    expect(episodes()![1]).toBe(other);
  });

  it('refreshPodcastCards never lets an older re-read overwrite a newer card (edit, reload or mid-update)', async () => {
    const service = TestBed.inject(EpisodeUpdateService);
    const http = TestBed.inject(HttpTestingController);
    const episodes = signal<ApiEpisode[] | undefined>([card('a'), card('b'), card('c')]);
    const done = service.refreshPodcastCards(episodes, { podcastId: pod }, id => id === 'c');
    await Promise.resolve();
    // While the GETs are in flight: card a is saved inline (newer body), card c is mid-update.
    const newerA = card('a', { lang: 'es', ignored: true });
    episodes.set(episodes()!.map(x => x.id === 'a' ? newerA : x));
    http.expectOne(api('/episode/a')).flush({ ...card('a'), lang: 'hi' });
    http.expectOne(api('/episode/b')).flush({ ...card('b'), lang: 'hi' });
    http.expectOne(api('/episode/c')).flush({ ...card('c'), lang: 'hi' });
    await done;
    expect(episodes()![0]).toBe(newerA);
    expect(episodes()!.map(x => [x.id, x.lang])).toEqual([['a', 'es'], ['b', 'hi'], ['c', undefined]]);
  });

  it('refreshPodcastCards drops the re-read when the list was reloaded meanwhile', async () => {
    const service = TestBed.inject(EpisodeUpdateService);
    const http = TestBed.inject(HttpTestingController);
    const episodes = signal<ApiEpisode[] | undefined>([card('a')]);
    const done = service.refreshPodcastCards(episodes, { podcastId: pod });
    await Promise.resolve();
    const reloaded = [card('a', { lang: 'fr' })];
    episodes.set(reloaded);
    http.expectOne(api('/episode/a')).flush({ ...card('a'), lang: 'hi' });
    await done;
    expect(episodes()).toBe(reloaded);
  });
});

describe('EpisodeUpdateService un-tweet outcome and markUnTweeted (RPP#1936)', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), provideHttpClient(), provideHttpClientTesting()]
    });
  });

  afterEach(() => TestBed.inject(HttpTestingController).verify());

  async function flushPatchThenGet(
    contentKind: string | undefined,
    patchPath: string,
    patchBody: unknown,
    patchResponse: object | null,
    refreshed: ApiEpisode
  ) {
    const http = TestBed.inject(HttpTestingController);
    await Promise.resolve();
    const patch = http.expectOne((r) => r.method === 'PATCH');
    expect(patch.request.url).toBe(api(patchPath));
    expect(patch.request.body).toEqual(patchBody);
    patch.flush(patchResponse, { status: 202, statusText: 'Accepted' });
    let refresh = http.match(api(`/episode/${id}`));
    for (let i = 0; i < 10 && refresh.length === 0; i++) {
      await Promise.resolve();
      refresh = http.match(api(`/episode/${id}`));
    }
    expect(refresh).toHaveLength(1);
    refresh[0].flush(refreshed);
  }

  it('untweet returns the GET body as the episode and surfaces tweetDeleteFailure + tweetPostId from the PATCH response', async () => {
    const service = TestBed.inject(EpisodeUpdateService);
    const stillTweeted = { ...row(), tweeted: true } as ApiEpisode;
    const done = service.untweet(stillTweeted);
    await flushPatchThenGet(undefined, `/episode/${podcastId}/${id}`, { tweeted: false },
      { tweetDeleted: false, tweetDeleteFailure: 'TooManyRequests', tweetPostId: '1850000000000000001', blueskyPostDeleted: null, searchIndexerState: null },
      stillTweeted);

    const outcome = await done;
    expect(outcome.tweetDeleteFailure).toBe('TooManyRequests');
    expect(outcome.tweetPostId).toBe('1850000000000000001');
    expect(outcome.episode.id).toBe(id);
    expect(outcome.episode.tweeted).toBe(true);
  });

  it('untweet reports no failure and no post id for an empty 202 or a clean delete', async () => {
    const service = TestBed.inject(EpisodeUpdateService);
    const done = service.untweet({ ...row(), tweeted: true } as ApiEpisode);
    await flushPatchThenGet(undefined, `/episode/${podcastId}/${id}`, { tweeted: false }, null, row());
    expect(await done).toEqual({ episode: expect.objectContaining({ id }), tweetDeleteFailure: null, tweetPostId: null });

    const again = service.untweet({ ...row(), tweeted: true } as ApiEpisode);
    await flushPatchThenGet(undefined, `/episode/${podcastId}/${id}`, { tweeted: false },
      { tweetDeleted: true, blueskyPostDeleted: null, searchIndexerState: null }, row());
    expect(await again).toEqual({ episode: expect.objectContaining({ id }), tweetDeleteFailure: null, tweetPostId: null });
  });

  it('untweet reads the outcome from a playable PATCH too (film)', async () => {
    const service = TestBed.inject(EpisodeUpdateService);
    const done = service.untweet({ ...row('Film'), tweeted: true } as ApiEpisode);
    await flushPatchThenGet('Film', `/film/${id}`, { tweeted: false },
      { tweetDeleted: false, tweetDeleteFailure: 'Failed', blueskyPostDeleted: null, searchIndexerState: null }, row('Film'));
    const outcome = await done;
    expect(outcome.tweetDeleteFailure).toBe('Failed');
    expect(outcome.tweetPostId).toBeNull();
  });

  it('markUnTweeted PATCHes { markUnTweeted: true } (no tweeted flag) on each kind route, then GETs and returns the GET body', async () => {
    const service = TestBed.inject(EpisodeUpdateService);
    const cases: [string | undefined, string][] = [
      [undefined, `/episode/${podcastId}/${id}`],
      ['NewsReport', `/newsreport/${id}`],
      ['TvShowEpisode', `/tvshowepisode/${id}`],
      ['Film', `/film/${id}`]
    ];
    for (const [kind, path] of cases) {
      const done = service.markUnTweeted({ ...row(kind), tweeted: true } as ApiEpisode);
      await flushPatchThenGet(kind, path, { markUnTweeted: true }, null, { ...row(kind), tweeted: false } as ApiEpisode);
      const episode = await done;
      expect(episode.tweeted).toBe(false);
    }
  });

  it('markUnTweeted binds the GET body, never the PATCH response', async () => {
    const service = TestBed.inject(EpisodeUpdateService);
    const done = service.markUnTweeted({ ...row(), tweeted: true } as ApiEpisode);
    await flushPatchThenGet(undefined, `/episode/${podcastId}/${id}`, { markUnTweeted: true },
      { tweeted: true, title: 'from-patch' }, { ...row(), title: 'from-get', tweeted: false } as ApiEpisode);
    expect((await done).title).toBe('from-get');
  });
});
