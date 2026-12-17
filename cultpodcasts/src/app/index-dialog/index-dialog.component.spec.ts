import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { of } from 'rxjs';
import { environment } from '../../environments/environment';
import { AuthServiceWrapper } from '../auth-service-wrapper.class';
import { BACKLOG_JOB_MAX_POLL_FAILURES, BACKLOG_JOB_POLL_INTERVAL_MS } from '../backlog-job';
import { IndexDialogComponent, IndexDialogData } from './index-dialog.component';

describe('IndexDialogComponent', () => {
  let close: ReturnType<typeof vi.fn>;
  let getAccessTokenSilently: ReturnType<typeof vi.fn>;

  async function configure(data: IndexDialogData) {
    close = vi.fn();
    getAccessTokenSilently = vi.fn(() => of('test-token'));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
      imports: [IndexDialogComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: MatDialogRef, useValue: { close } },
        { provide: MAT_DIALOG_DATA, useValue: data },
        { provide: AuthServiceWrapper, useValue: { authService: { getAccessTokenSilently } } }
      ]
    }).compileComponents();
  }

  afterEach(() => {
    TestBed.inject(HttpTestingController).verify();
    vi.restoreAllMocks();
  });

  async function settle(): Promise<void> {
    for (let i = 0; i < 5; i++) {
      await Promise.resolve();
    }
  }

  function expectPost(path: string, body: object = {}) {
    const req = TestBed.inject(HttpTestingController).expectOne(new URL(path, environment.api).toString());
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual(body);
    expect(req.request.headers.get('Authorization')).toBe('Bearer test-token');
    return req;
  }

  it('indexes a podcast by name and closes with the episode ids, as before', async () => {
    await configure({ kind: 'podcast', name: 'Show & Co' });
    const sut = TestBed.createComponent(IndexDialogComponent).componentInstance;
    await settle();
    expectPost('/podcast/index/Show%20%26%20Co').flush({
      indexedEpisodes: [{ podcastId: 'p', episodeId: 'e', spotify: true, apple: false, youtube: false, subjects: [] }],
      indexStatus: 'Performed'
    });
    await settle();
    expect(sut.subject()).toBe('Podcast');
    expect(close).toHaveBeenCalledWith({ updated: true, episodeIds: ['p/e'] });
  });

  it('asks for an admin token for the backlog index and a curate token for the hub index', async () => {
    await configure({ kind: 'podcast', name: 'Show', backlog: true });
    TestBed.createComponent(IndexDialogComponent);
    await settle();
    expectPost('/podcast/index/Show/backlog').flush({ indexedEpisodes: [], indexStatus: 'Performed' });
    await settle();
    expect(getAccessTokenSilently).toHaveBeenCalledWith(
      expect.objectContaining({ authorizationParams: expect.objectContaining({ scope: 'admin' }) })
    );

    await configure({ kind: 'podcast', name: 'Show' });
    TestBed.createComponent(IndexDialogComponent);
    await settle();
    expectPost('/podcast/index/Show').flush({ indexedEpisodes: [], indexStatus: 'Performed' });
    await settle();
    expect(getAccessTokenSilently).toHaveBeenCalledWith(
      expect.objectContaining({ authorizationParams: expect.objectContaining({ scope: 'curate' }) })
    );
  });
  it('maps a podcast 400 and 404 as before', async () => {
    await configure({ kind: 'podcast', name: 'Show' });
    TestBed.createComponent(IndexDialogComponent);
    await settle();
    expectPost('/podcast/index/Show').flush(null, { status: 400, statusText: 'Bad Request' });
    await settle();
    expect(close).toHaveBeenCalledWith({ podcastNotAutoIndex: true });

    await configure({ kind: 'podcast', name: 'Show' });
    TestBed.createComponent(IndexDialogComponent);
    await settle();
    expectPost('/podcast/index/Show').flush(null, { status: 404, statusText: 'Not Found' });
    await settle();
    expect(close).toHaveBeenCalledWith({ podcastNotFound: true });
  });

  it('posts to /podcast/index/{name}/backlog (not ?backlog=true, which the Api drops) when IndexDialogData.backlog is set and maps 409 / 504', async () => {
    await configure({ kind: 'podcast', name: 'Show', backlog: true });
    TestBed.createComponent(IndexDialogComponent);
    await settle();
    expectPost('/podcast/index/Show/backlog').flush({
      indexedEpisodes: [],
      indexStatus: 'Performed'
    });
    await settle();
    expect(close).toHaveBeenCalledWith({ updated: true, episodeIds: [] });

    for (const [status, expected] of [
      [409, { alreadyRunning: true }],
      [504, { timedOut: true, message: 'x' }]
    ] as const) {
      await configure({ kind: 'podcast', name: 'Show', backlog: true });
      TestBed.createComponent(IndexDialogComponent);
      await settle();
      expectPost('/podcast/index/Show/backlog').flush(
        { reason: status === 409 ? 'indexingInProgress' : 'TimedOut', message: 'x' },
        { status, statusText: 'Error' }
      );
      await settle();
      expect(close).toHaveBeenCalledWith(expected);
    }
  });

  it('posts { requirePreview: true } to the backlog route when confirming a kept preview, and closes with the episode ids', async () => {
    await configure({ kind: 'podcast', name: 'Show', backlog: true, requirePreview: true });
    TestBed.createComponent(IndexDialogComponent);
    await settle();
    expectPost('/podcast/index/Show/backlog', { requirePreview: true }).flush({
      indexedEpisodes: [{ podcastId: 'p', episodeId: 'e', spotify: true, apple: false, youtube: false, subjects: [] }],
      indexStatus: 'Performed',
      usedPreview: true,
      message: 'Indexed the episodes found by the preview.'
    });
    await settle();
    expect(close).toHaveBeenCalledWith({
      updated: true,
      episodeIds: ['p/e'],
      usedPreview: true,
      message: 'Indexed the episodes found by the preview.'
    });
  });

  it('posts {} to the backlog route on the index-anyway fallback (no kept preview), and never sends requirePreview on the hub Index', async () => {
    await configure({ kind: 'podcast', name: 'Show', backlog: true });
    TestBed.createComponent(IndexDialogComponent);
    await settle();
    expectPost('/podcast/index/Show/backlog', {}).flush({ indexedEpisodes: [], indexStatus: 'Performed' });
    await settle();

    await configure({ kind: 'podcast', name: 'Show', requirePreview: true });
    TestBed.createComponent(IndexDialogComponent);
    await settle();
    expectPost('/podcast/index/Show', {}).flush({ indexedEpisodes: [], indexStatus: 'Performed' });
    await settle();
  });

  it('maps a backlog 409 previewExpired to previewExpired with the Api message, and NOT alreadyRunning', async () => {
    await configure({ kind: 'podcast', name: 'Show', backlog: true, requirePreview: true });
    TestBed.createComponent(IndexDialogComponent);
    await settle();
    expectPost('/podcast/index/Show/backlog', { requirePreview: true }).flush(
      { reason: 'previewExpired', message: 'The preview expired. Count again.' },
      { status: 409, statusText: 'Conflict' }
    );
    await settle();
    expect(close).toHaveBeenCalledWith({ previewExpired: true, message: 'The preview expired. Count again.' });
    expect(close).not.toHaveBeenCalledWith(expect.objectContaining({ alreadyRunning: true }));
  });

  it('maps a backlog 409 previewExpired without a message to previewExpired alone', async () => {
    await configure({ kind: 'podcast', name: 'Show', backlog: true, requirePreview: true });
    TestBed.createComponent(IndexDialogComponent);
    await settle();
    expectPost('/podcast/index/Show/backlog', { requirePreview: true }).flush(
      { reason: 'previewExpired' },
      { status: 409, statusText: 'Conflict' }
    );
    await settle();
    expect(close).toHaveBeenCalledWith({ previewExpired: true });
  });

  it('still maps a 409 indexingInProgress (or a 409 with no reason) to alreadyRunning', async () => {
    for (const body of [
      { reason: 'indexingInProgress', message: 'Another index is running.' },
      null,
      'Conflict'
    ]) {
      await configure({ kind: 'podcast', name: 'Show', backlog: true, requirePreview: true });
      TestBed.createComponent(IndexDialogComponent);
      await settle();
      expectPost('/podcast/index/Show/backlog', { requirePreview: true }).flush(body, { status: 409, statusText: 'Conflict' });
      await settle();
      expect(close).toHaveBeenCalledWith({ alreadyRunning: true });
    }
  });

  it('carries the backlog 504 message so the curator is told what the cut means, but the hub Index 504 stays message-free', async () => {
    await configure({ kind: 'podcast', name: 'Show', backlog: true, requirePreview: true });
    TestBed.createComponent(IndexDialogComponent);
    await settle();
    expectPost('/podcast/index/Show/backlog', { requirePreview: true }).flush(
      { reason: 'TimedOut', message: 'The backlog index ran out of time.' },
      { status: 504, statusText: 'Gateway Timeout' }
    );
    await settle();
    expect(close).toHaveBeenCalledWith({ timedOut: true, message: 'The backlog index ran out of time.' });

    await configure({ kind: 'podcast', name: 'Show' });
    TestBed.createComponent(IndexDialogComponent);
    await settle();
    expectPost('/podcast/index/Show').flush(
      { reason: 'TimedOut', message: 'Indexing ran out of time.' },
      { status: 504, statusText: 'Gateway Timeout' }
    );
    await settle();
    expect(close).toHaveBeenCalledWith({ timedOut: true });

    await configure({ kind: 'podcast', name: 'Show', backlog: true });
    TestBed.createComponent(IndexDialogComponent);
    await settle();
    expectPost('/podcast/index/Show/backlog').flush(null, { status: 504, statusText: 'Gateway Timeout' });
    await settle();
    expect(close).toHaveBeenCalledWith({ timedOut: true });
  });

  it('maps short-lookback podcast 409 / 504 without carrying the Api 504 message (hub Index)', async () => {
    for (const [status, expected] of [
      [409, { alreadyRunning: true }],
      [504, { timedOut: true }]
    ] as const) {
      await configure({ kind: 'podcast', name: 'Show' });
      TestBed.createComponent(IndexDialogComponent);
      await settle();
      expectPost('/podcast/index/Show').flush(
        { reason: status === 409 ? 'indexingInProgress' : 'TimedOut', message: 'x' },
        { status, statusText: 'Error' }
      );
      await settle();
      expect(close).toHaveBeenCalledWith(expected);
    }
  });

  it('passes usedPreview and message through on a successful backlog index (website#745)', async () => {
    await configure({ kind: 'podcast', name: 'Show', backlog: true });
    TestBed.createComponent(IndexDialogComponent);
    await settle();
    expectPost('/podcast/index/Show/backlog').flush({
      indexedEpisodes: [{ podcastId: 'p', episodeId: 'e', spotify: false, apple: false, youtube: true, subjects: [] }],
      usedPreview: true,
      message: 'Indexed the episodes found by the preview.'
    });
    await settle();
    expect(close).toHaveBeenCalledWith({
      updated: true,
      episodeIds: ['p/e'],
      usedPreview: true,
      message: 'Indexed the episodes found by the preview.'
    });
  });

  it('indexes a news outlet by name on the newsorganisation route and closes with the item ids', async () => {
    await configure({ kind: 'catalogueParent', hub: 'news', name: 'Desk 24/7' });
    const sut = TestBed.createComponent(IndexDialogComponent).componentInstance;
    await settle();
    expectPost('/newsorganisation/index/Desk%2024%2F7').flush({ indexedItemIds: ['a'], searchIndexerState: 'Executed' });
    await settle();
    expect(sut.subject()).toBe('News Outlet');
    expect(close).toHaveBeenCalledWith({ updated: true, itemIds: ['a'], searchIndexerState: 'Executed' });
  });

  it('closes with enrichOnly when the outlet is not auto-indexed and only Spotify / Apple links were filled (#1400)', async () => {
    await configure({ kind: 'catalogueParent', hub: 'news', name: 'Law and Crime' });
    TestBed.createComponent(IndexDialogComponent);
    await settle();
    expectPost('/newsorganisation/index/Law%20and%20Crime').flush({ indexedItemIds: ['a'], searchIndexerState: 'Executed', enrichOnly: true });
    await settle();
    expect(close).toHaveBeenCalledWith({ updated: true, itemIds: ['a'], searchIndexerState: 'Executed', enrichOnly: true });
  });

  it('maps a TV show 400 (with reason), 404, 409, 503 (EnrichFailed, or a generic unavailable when the body has no reason or is not JSON) and 504 (timed out), and stays open with an error otherwise', async () => {
    for (const [status, body, expected] of [
      [400, { reason: 'SourcePodcastStillExists' }, { notIndexable: true, reason: 'SourcePodcastStillExists' }],
      [400, { reason: 'NothingToEnrich', message: 'No link.' }, { notIndexable: true, reason: 'NothingToEnrich', message: 'No link.' }],
      [404, null, { notFound: true }],
      [409, ['x', 'y'], { ambiguous: true }],
      [504, { reason: 'TimedOut', message: 'Indexing ran out of time.' }, { timedOut: true }],
      [503, { reason: 'EnrichFailed', message: 'Lookup failed.' }, { enrichFailed: true, message: 'Lookup failed.' }],
      [503, { reason: 'EnrichFailed' }, { enrichFailed: true }],
      [503, {}, { unavailable: true }],
      [503, 'Service Unavailable', { unavailable: true }]
    ] as const) {
      await configure({ kind: 'catalogueParent', hub: 'tv', name: 'Nightly' });
      TestBed.createComponent(IndexDialogComponent);
      await settle();
      expectPost('/tvshow/index/Nightly').flush(body, { status, statusText: 'Error' });
      await settle();
      expect(close).toHaveBeenCalledWith(expected);
    }

    await configure({ kind: 'catalogueParent', hub: 'tv', name: 'Nightly' });
    const sut = TestBed.createComponent(IndexDialogComponent).componentInstance;
    await settle();
    expectPost('/tvshow/index/Nightly').flush({ error: 'Unable to index TV show' }, { status: 500, statusText: 'Error' });
    await settle();
    expect(sut.sendError()).toBe(true);
    expect(sut.isSending()).toBe(false);
    expect(sut.subject()).toBe('TV Show');
  });

  describe('backlog confirm job (RPP #1668)', () => {
    const accepted = {
      status: 'Queued',
      jobId: '11111111-1111-1111-1111-111111111111',
      enqueuedUtc: '2026-12-17T10:00:00Z',
      statusPath: 'podcast/index/Show/backlog/status'
    };
    const statusUrl = () => new URL('/podcast/index/Show/backlog/status', environment.api).toString();
    const job = (over: object) => ({
      status: 'Running',
      jobId: accepted.jobId,
      totalEpisodes: 100,
      processedEpisodes: 0,
      savedEpisodes: 0,
      ...over
    });

    async function tick(ms = BACKLOG_JOB_POLL_INTERVAL_MS) {
      await vi.advanceTimersByTimeAsync(ms);
      await settle();
    }

    beforeEach(() => { vi.useFakeTimers(); });
    afterEach(() => { vi.useRealTimers(); });

    it('sends Prefer: respond-async on the backlog POST only, never on the hub Index', async () => {
      await configure({ kind: 'podcast', name: 'Show', backlog: true, requirePreview: true });
      TestBed.createComponent(IndexDialogComponent);
      await settle();
      expect(expectPost('/podcast/index/Show/backlog', { requirePreview: true }).request.headers.get('Prefer'))
        .toBe('respond-async');

      await configure({ kind: 'podcast', name: 'Show' });
      TestBed.createComponent(IndexDialogComponent);
      await settle();
      expect(expectPost('/podcast/index/Show').request.headers.get('Prefer')).toBeNull();
    });

    it('polls the status after a 202 until Completed, shows progress, and closes with the final counts (not the 202 body)', async () => {
      await configure({ kind: 'podcast', name: 'Show', backlog: true, requirePreview: true });
      const sut = TestBed.createComponent(IndexDialogComponent).componentInstance;
      await settle();
      expectPost('/podcast/index/Show/backlog', { requirePreview: true }).flush(accepted, { status: 202, statusText: 'Accepted' });
      await settle();

      const http = TestBed.inject(HttpTestingController);
      let req = http.expectOne(statusUrl());
      expect(req.request.method).toBe('GET');
      expect(req.request.headers.get('Authorization')).toBe('Bearer test-token');
      req.flush(job({ status: 'Queued', totalEpisodes: 0 }));
      await settle();
      expect(sut.isPollingJob()).toBe(true);
      expect(close).not.toHaveBeenCalled();

      await tick();
      req = http.expectOne(statusUrl());
      req.flush(job({ processedEpisodes: 40, savedEpisodes: 38 }));
      await settle();
      expect(sut.progressLabel()).toBe('Indexing the backlog: 40 of 100 episodes processed');
      expect(close).not.toHaveBeenCalled();

      await tick();
      http.expectOne(statusUrl()).flush(job({ status: 'Completed', processedEpisodes: 100, savedEpisodes: 97 }));
      await settle();
      expect(close).toHaveBeenCalledWith({ updated: true, backlogJob: { total: 100, processed: 100, saved: 97 } });
    });

    it('closes with a resumable failure carrying the Api reason when the job Failed', async () => {
      await configure({ kind: 'podcast', name: 'Show', backlog: true });
      TestBed.createComponent(IndexDialogComponent);
      await settle();
      expectPost('/podcast/index/Show/backlog').flush(accepted, { status: 202, statusText: 'Accepted' });
      await settle();
      TestBed.inject(HttpTestingController).expectOne(statusUrl()).flush(
        job({ status: 'Failed', processedEpisodes: 30, savedEpisodes: 30, failureReason: 'Progress is kept; confirm again to resume.' })
      );
      await settle();
      expect(close).toHaveBeenCalledWith({
        backlogFailed: true,
        backlogJob: { total: 100, processed: 30, saved: 30 },
        message: 'Progress is kept; confirm again to resume.'
      });
    });

    it('keeps the 409 UX on the 202 flow: indexingInProgress and previewExpired close as before and nothing is polled', async () => {
      for (const [reason, expected] of [
        ['indexingInProgress', { alreadyRunning: true }],
        ['previewExpired', { previewExpired: true, message: 'm' }]
      ] as const) {
        await configure({ kind: 'podcast', name: 'Show', backlog: true, requirePreview: true });
        TestBed.createComponent(IndexDialogComponent);
        await settle();
        expectPost('/podcast/index/Show/backlog', { requirePreview: true }).flush(
          { reason, message: 'm' }, { status: 409, statusText: 'Conflict' });
        await settle();
        expect(close).toHaveBeenCalledWith(expected);
        TestBed.inject(HttpTestingController).expectNone(statusUrl());
      }
    });

    it('tolerates transient status failures, and stays open with an error after repeated ones', async () => {
      await configure({ kind: 'podcast', name: 'Show', backlog: true });
      const sut = TestBed.createComponent(IndexDialogComponent).componentInstance;
      await settle();
      expectPost('/podcast/index/Show/backlog').flush(accepted, { status: 202, statusText: 'Accepted' });
      await settle();
      const http = TestBed.inject(HttpTestingController);
      http.expectOne(statusUrl()).flush(null, { status: 500, statusText: 'Error' });
      await tick();
      http.expectOne(statusUrl()).flush(job({ status: 'Completed', processedEpisodes: 100, savedEpisodes: 100 }));
      await settle();
      expect(close).toHaveBeenCalledWith({ updated: true, backlogJob: { total: 100, processed: 100, saved: 100 } });

      await configure({ kind: 'podcast', name: 'Show', backlog: true });
      const failing = TestBed.createComponent(IndexDialogComponent).componentInstance;
      await settle();
      expectPost('/podcast/index/Show/backlog').flush(accepted, { status: 202, statusText: 'Accepted' });
      await settle();
      for (let i = 0; i < BACKLOG_JOB_MAX_POLL_FAILURES; i++) {
        TestBed.inject(HttpTestingController).expectOne(statusUrl()).flush(null, { status: 500, statusText: 'Error' });
        await tick();
      }
      expect(failing.sendError()).toBe(true);
      expect(failing.isPollingJob()).toBe(false);
      expect(sut.sendError()).toBe(false);
    });

    it('stops polling when the dialog is destroyed (navigation) and does not close', async () => {
      await configure({ kind: 'podcast', name: 'Show', backlog: true });
      const fixture = TestBed.createComponent(IndexDialogComponent);
      await settle();
      expectPost('/podcast/index/Show/backlog').flush(accepted, { status: 202, statusText: 'Accepted' });
      await settle();
      const http = TestBed.inject(HttpTestingController);
      http.expectOne(statusUrl()).flush(job({}));
      await settle();
      fixture.destroy();
      await tick(BACKLOG_JOB_POLL_INTERVAL_MS * 3);
      http.expectNone(statusUrl());
      expect(close).not.toHaveBeenCalled();
    });

    it('watchJob polls without POSTing and maps Idle to noBacklogJob; closeKeepRunning closes with backlogInBackground', async () => {
      await configure({ kind: 'podcast', name: 'Show', backlog: true, watchJob: true });
      TestBed.createComponent(IndexDialogComponent);
      await settle();
      TestBed.inject(HttpTestingController).expectNone(new URL('/podcast/index/Show/backlog', environment.api).toString());
      TestBed.inject(HttpTestingController).expectOne(statusUrl()).flush(job({ status: 'Idle', totalEpisodes: 0 }));
      await settle();
      expect(close).toHaveBeenCalledWith({ noBacklogJob: true });

      await configure({ kind: 'podcast', name: 'Show', backlog: true, watchJob: true });
      const sut = TestBed.createComponent(IndexDialogComponent).componentInstance;
      await settle();
      TestBed.inject(HttpTestingController).expectOne(statusUrl()).flush(job({}));
      await settle();
      sut.closeKeepRunning();
      expect(close).toHaveBeenCalledWith({ backlogInBackground: true });
    });

    it('still binds the old synchronous 200 body (until RPP removes the sync shim)', async () => {
      await configure({ kind: 'podcast', name: 'Show', backlog: true });
      TestBed.createComponent(IndexDialogComponent);
      await settle();
      expectPost('/podcast/index/Show/backlog').flush({ indexedEpisodes: [], indexStatus: 'Performed' });
      await settle();
      expect(close).toHaveBeenCalledWith({ updated: true, episodeIds: [] });
    });
  });
});
