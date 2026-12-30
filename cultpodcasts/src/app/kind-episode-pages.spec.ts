import { ComponentFixture, TestBed } from '@angular/core/testing';
import { PLATFORM_ID, provideZonelessChangeDetection, RESPONSE_INIT, Type } from '@angular/core';
import { ActivatedRoute, provideRouter, Router } from '@angular/router';
import { of } from 'rxjs';
import { FilmPageComponent } from './film-page/film-page.component';
import { TvShowEpisodeComponent } from './tv-show-episode/tv-show-episode.component';
import { NewsReportComponent } from './news-report/news-report.component';
import { routes } from './app.routes';
import { GuidService } from './guid.service';
import { EpisodeService } from './episode.service';
import { SeoService } from './seo.service';
import { SearchResult } from './search-result.interface';
import { AuthServiceWrapper } from './auth-service-wrapper.class';
import { SiteService } from './site.service';
import { ODataService } from './odata.service';
import { PlayerService } from './player.service';
import { ProfileService } from './profile.service';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';

const id = '00112233-4455-4677-8899-aabbccddeeff';

function hit(overrides: Partial<SearchResult> = {}): SearchResult {
  return {
    id,
    podcastName: 'Nightly',
    episodeTitle: 'One Off',
    episodeDescription: 'Desc',
    release: new Date('2026-01-02T00:00:00Z'),
    duration: '01:00:00',
    ...overrides,
  };
}

describe('kind episode pages', () => {
  const guids = new GuidService();

  async function render<T>(
    component: Type<T>,
    options: {
      path: string;
      params: Record<string, string>;
      episode?: SearchResult;
      idHit?: SearchResult;
      searchHits?: SearchResult[];
      platform?: string;
      responseInit?: { status?: number; headers: Headers };
    }
  ): Promise<{
    fixture: ComponentFixture<T>;
    lookedUp: Array<{ episodeId: string; name: string; kind?: string }>;
    idFallbacks: string[];
    kvLookups: Array<{ episodeId: string; name: string; show?: string }>;
    nav: ReturnType<typeof vi.spyOn>;
  }> {
    const lookedUp: Array<{ episodeId: string; name: string; kind?: string }> = [];
    const idFallbacks: string[] = [];
    const kvLookups: Array<{ episodeId: string; name: string; show?: string }> = [];
    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
      imports: [component],
      providers: [
        provideZonelessChangeDetection(),
        provideRouter(routes),
        GuidService,
        { provide: PLATFORM_ID, useValue: options.platform ?? 'browser' },
        {
          provide: ActivatedRoute,
          useValue: {
            params: of(options.params),
            queryParams: of({}),
            snapshot: { params: options.params },
          },
        },
        {
          provide: AuthServiceWrapper,
          useValue: { roles: of([] as string[]), isSignedIn: of(false) },
        },
        {
          provide: SiteService,
          useValue: {
            setQuery: () => undefined,
            setPodcast: () => undefined,
            setSubject: () => undefined,
          },
        },
        { provide: ODataService, useValue: { getEntities: () => of({ entities: options.searchHits ?? ([] as SearchResult[]) }) } },
        {
          provide: PlayerService,
          useValue: {
            episode: () => undefined,
            mode: () => 'dock',
            play: () => undefined,
            isQueuedId: () => false,
            queuedKeys: () => new Set<string>(),
            toggleQueue: () => undefined,
          },
        },
        {
          provide: ProfileService,
          useValue: { isAuthenticated$: of(false), bookmarks$: of(new Set<string>()) },
        },
        { provide: MatDialog, useValue: { open: vi.fn() } },
        { provide: MatSnackBar, useValue: { open: vi.fn() } },
        ...(options.responseInit ? [{ provide: RESPONSE_INIT, useValue: options.responseInit }] : []),
        {
          provide: EpisodeService,
          useValue: {
            getEpisodeDetailsFromKvViaApi: async (episodeId: string, name: string, show?: string) => {
              kvLookups.push({ episodeId, name, show });
              return undefined;
            },
            GetEpisodeDetailsFromApi: async (episodeId: string, name: string, kind?: string) => {
              lookedUp.push({ episodeId, name, kind });
              return options.episode;
            },
            getPlayableById: async (episodeId: string) => {
              idFallbacks.push(episodeId);
              return options.idHit;
            },
          },
        },
        { provide: SeoService, useValue: { AddMetaTags: () => undefined } },
      ],
    }).compileComponents();

    const router = TestBed.inject(Router);
    Object.defineProperty(router, 'url', { configurable: true, get: () => options.path });
    const nav = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
    const fixture = TestBed.createComponent(component);
    fixture.detectChanges();
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve, 0));
    fixture.detectChanges();
    return { fixture, lookedUp, idFallbacks, kvLookups, nav };
  }

  it('keeps the loading shell up while an old unprefixed id leaves for its film', async () => {
    const shortId = guids.toBase64(id);
    const { fixture, lookedUp, nav } = await render(FilmPageComponent, {
      path: `/podcast/${encodeURIComponent('Old Show')}/${shortId}`,
      params: { slug: 'Old Show', query: shortId },
      episode: hit({ contentKind: 'Film', podcastName: '', episodeTitle: 'One Off' }),
    });

    expect(lookedUp).toEqual([{ episodeId: id, name: 'Old Show', kind: 'Film' }]);
    expect(String(nav.mock.calls[0][0])).toBe(`/film/${encodeURIComponent('One Off')}`);
    expect(fixture.nativeElement.querySelector('[aria-label="Loading episode"]')).toBeTruthy();
    expect(fixture.nativeElement.textContent).not.toContain('Film not found');
    expect(fixture.nativeElement.querySelector('a.hero-pill')).toBeNull();
  });

  it('shows a film at its name address, found through search, with no parent line', async () => {
    const { fixture, nav } = await render(FilmPageComponent, {
      path: `/film/${encodeURIComponent('One Off')}`,
      params: { slug: 'One Off' },
      searchHits: [hit({ contentKind: 'Film', podcastName: 'Studio', episodeTitle: 'One Off' })],
    });

    expect(nav).not.toHaveBeenCalled();
    expect(fixture.nativeElement.textContent).toContain('One Off');
    expect(fixture.nativeElement.querySelector('a.hero-pill')).toBeNull();
    expect(fixture.nativeElement.textContent).not.toContain('Studio');
  });

  it('answers an old film id link with a briefly cached 301 to the name that keeps the query (website #922)', async () => {
    const responseInit: { status?: number; headers: Headers } = { headers: new Headers() };
    const shortId = guids.toCatalogueShortId(id, 'Film');
    await render(FilmPageComponent, {
      path: `/film/One%20Off/${shortId}?utm_source=x&n=1`,
      params: { slug: 'One Off', query: shortId },
      episode: hit({ contentKind: 'Film', podcastName: '', episodeTitle: 'One Off' }),
      platform: 'server',
      responseInit,
    });

    expect(responseInit.status).toBe(301);
    expect(responseInit.headers.get('Location')).toBe('/film/One%20Off?utm_source=x&n=1');
    expect(responseInit.headers.get('Cache-Control')).toBe('public, max-age=300');
  });

  it('corrects a film name\'s casing with a briefly cached 301 that keeps the query', async () => {
    const responseInit: { status?: number; headers: Headers } = { headers: new Headers() };
    await render(FilmPageComponent, {
      path: '/film/one%20off?utm_source=x',
      params: { slug: 'one off' },
      searchHits: [hit({ contentKind: 'Film', podcastName: '', episodeTitle: 'One Off' })],
      platform: 'server',
      responseInit,
    });

    expect(responseInit.status).toBe(301);
    expect(responseInit.headers.get('Location')).toBe('/film/One%20Off?utm_source=x');
    expect(responseInit.headers.get('Cache-Control')).toBe('public, max-age=300');
  });

  it('points a TV episode parent at /tv/ and does not flash not found during a move', async () => {
    const responseInit: { status?: number; headers: Headers } = { headers: new Headers() };
    const legacy = guids.toBase64(id);
    const moving = await render(TvShowEpisodeComponent, {
      path: `/podcast/Old%20Show/${legacy}`,
      params: { slug: 'Old Show', query: legacy },
      episode: hit({ contentKind: 'TvShowEpisode', podcastName: 'Nightly', episodeTitle: 'Part' }),
      platform: 'server',
      responseInit,
    });
    expect(moving.lookedUp).toEqual([{ episodeId: id, name: 'Old Show', kind: 'TvShowEpisode' }]);
    expect(responseInit.status).toBe(301);
    expect(responseInit.headers.get('Location')).toBe(`/tv/${encodeURIComponent('Nightly')}/${guids.toCatalogueShortId(id, 'TvShowEpisode')}`);
    expect(moving.fixture.nativeElement.textContent).not.toContain('TV episode not found');

    const shortId = guids.toCatalogueShortId(id, 'TvShowEpisode');
    const stayed = await render(TvShowEpisodeComponent, {
      path: `/tv/${encodeURIComponent('Nightly')}/${shortId}`,
      params: { slug: 'Nightly', query: shortId },
      episode: hit({ contentKind: 'TvShowEpisode', podcastName: 'Nightly', episodeTitle: 'Part' }),
    });
    expect(stayed.lookedUp).toEqual([{ episodeId: id, name: 'Nightly', kind: 'TvShowEpisode' }]);
    const pill = stayed.fixture.nativeElement.querySelector('a.hero-pill') as HTMLAnchorElement;
    expect(pill.getAttribute('href')).toBe('/tv/Nightly');
    expect(pill.textContent?.trim()).toBe('Nightly');
  });

  it('opens a film from the raw guid a card puts in the path, then uses the prefixed short id', async () => {
    const { fixture, lookedUp, nav } = await render(FilmPageComponent, {
      path: `/film/${encodeURIComponent('One Off')}/${id}`,
      params: { slug: 'One Off', query: id },
      episode: hit({ contentKind: 'Film', podcastName: '', episodeTitle: 'One Off' }),
    });

    expect(lookedUp).toEqual([{ episodeId: id, name: 'One Off', kind: 'Film' }]);
    expect(String(nav.mock.calls[0][0])).toBe(`/film/${encodeURIComponent('One Off')}`);
    expect(fixture.nativeElement.querySelector('[aria-label="Loading episode"]')).toBeTruthy();
    expect(fixture.nativeElement.textContent).not.toContain('Film not found');
    expect(fixture.nativeElement.querySelector('a.hero-pill')).toBeNull();
  });

  it('points a news report parent at /news/ and does not flash not found during a move', async () => {
    const responseInit: { status?: number; headers: Headers } = { headers: new Headers() };
    const legacy = guids.toBase64(id);
    const moving = await render(NewsReportComponent, {
      path: `/podcast/Old%20Desk/${legacy}`,
      params: { slug: 'Old Desk', query: legacy },
      episode: hit({ contentKind: 'NewsReport', podcastName: 'Desk', episodeTitle: 'Bulletin' }),
      platform: 'server',
      responseInit,
    });
    expect(moving.lookedUp).toEqual([{ episodeId: id, name: 'Old Desk', kind: 'NewsReport' }]);
    expect(responseInit.status).toBe(301);
    expect(responseInit.headers.get('Location')).toBe(`/news/${encodeURIComponent('Desk')}/${guids.toCatalogueShortId(id, 'NewsReport')}`);
    expect(moving.fixture.nativeElement.textContent).not.toContain('News report not found');

    const shortId = guids.toCatalogueShortId(id, 'NewsReport');
    const stayed = await render(NewsReportComponent, {
      path: `/news/${encodeURIComponent('Desk')}/${shortId}`,
      params: { slug: 'Desk', query: shortId },
      episode: hit({ contentKind: 'NewsReport', podcastName: 'Desk', episodeTitle: 'Bulletin' }),
    });
    expect(stayed.lookedUp).toEqual([{ episodeId: id, name: 'Desk', kind: 'NewsReport' }]);
    const pill = stayed.fixture.nativeElement.querySelector('a.hero-pill') as HTMLAnchorElement;
    expect(pill.getAttribute('href')).toBe('/news/Desk');
    expect(pill.textContent?.trim()).toBe('Desk');
    expect(stayed.fixture.nativeElement.textContent).toContain('Bulletin');
  });

  it('sends a missing news report back to the organisation hub', async () => {
    const shortId = guids.toCatalogueShortId(id, 'NewsReport');
    const { fixture } = await render(NewsReportComponent, {
      path: `/news/${encodeURIComponent('Desk')}/${shortId}`,
      params: { slug: 'Desk', query: shortId },
    });
    expect(fixture.nativeElement.textContent).toContain('News report not found');
    const link = fixture.nativeElement.querySelector('#cta-button a') as HTMLAnchorElement;
    expect(link.getAttribute('href')).toBe('/news/Desk');
  });

  it('falls back to an unkinded unique-id fetch when the name lookup misses', async () => {
    const shortId = guids.toCatalogueShortId(id, 'Film');
    const { fixture, lookedUp, idFallbacks, nav } = await render(FilmPageComponent, {
      path: `/film/${encodeURIComponent('One Off')}/${shortId}`,
      params: { slug: 'One Off', query: shortId },
      idHit: hit({ episodeTitle: 'One Off' }),
    });

    expect(lookedUp).toEqual([{ episodeId: id, name: 'One Off', kind: 'Film' }]);
    expect(idFallbacks).toEqual([id]);
    expect(nav).not.toHaveBeenCalled();
    expect(fixture.nativeElement.textContent).toContain('One Off');
    expect(fixture.nativeElement.textContent).not.toContain('Film not found');
  });

  it('still opens a news report from a full guid and moves it to the short id (SSR 301)', async () => {
    const responseInit: { status?: number; headers: Headers } = { headers: new Headers() };
    const { lookedUp, fixture } = await render(NewsReportComponent, {
      path: `/news/Desk/${id}`,
      params: { slug: 'Desk', query: id },
      episode: hit({ contentKind: 'NewsReport', podcastName: 'Desk', episodeTitle: 'Bulletin' }),
      platform: 'server',
      responseInit,
    });
    expect(lookedUp).toEqual([{ episodeId: id, name: 'Desk', kind: 'NewsReport' }]);
    expect(responseInit.status).toBe(301);
    expect(responseInit.headers.get('Location')).toBe(`/news/Desk/${guids.toCatalogueShortId(id, 'NewsReport')}`);
    expect(fixture.nativeElement.textContent).not.toContain('News report not found');
  });

  it('still opens a TV episode from a full guid in the browser and replaces it with the short id', async () => {
    const { lookedUp, nav } = await render(TvShowEpisodeComponent, {
      path: `/tv/Nightly/${id}`,
      params: { slug: 'Nightly', query: id },
      episode: hit({ contentKind: 'TvShowEpisode', podcastName: 'Nightly', episodeTitle: 'Part' }),
    });
    expect(lookedUp).toEqual([{ episodeId: id, name: 'Nightly', kind: 'TvShowEpisode' }]);
    expect(String(nav.mock.calls[0][0])).toBe(`/tv/Nightly/${guids.toCatalogueShortId(id, 'TvShowEpisode')}`);
  });

  it('does not redirect a short-id news page whose organisation name has reserved characters', async () => {
    const responseInit: { status?: number; headers: Headers } = { headers: new Headers() };
    const shortId = guids.toCatalogueShortId(id, 'NewsReport');
    const { fixture, nav } = await render(NewsReportComponent, {
      path: `/news/A%20&%20B:%20News/${shortId}`,
      params: { slug: 'A & B: News', query: shortId },
      episode: hit({ contentKind: 'NewsReport', podcastName: 'A & B: News', episodeTitle: 'Bulletin' }),
      responseInit,
    });
    expect(nav).not.toHaveBeenCalled();
    expect(responseInit.status).toBeUndefined();
    expect(fixture.nativeElement.textContent).toContain('Bulletin');
  });

  describe('a news report under a NewsShow (RPP #1652, nested)', () => {
    const underShow = (): SearchResult => hit({
      contentKind: 'NewsReport',
      podcastName: 'Desk News',
      episodeTitle: 'Bulletin',
      newsShowId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      newsShowName: 'Night Brief',
    });
    const shortId = guids.toCatalogueShortId(id, 'NewsReport');

    it('opens /news/{org}/{show}/{id}: the organisation-scoped lookup finds it, with no redirect and a link back to the show hub', async () => {
      const responseInit: { status?: number; headers: Headers } = { headers: new Headers() };
      const { fixture, lookedUp, idFallbacks, nav } = await render(NewsReportComponent, {
        path: `/news/Desk%20News/Night%20Brief/${shortId}`,
        params: { slug: 'Desk News', show: 'Night Brief', query: shortId },
        episode: underShow(),
        responseInit,
      });
      expect(lookedUp).toEqual([{ episodeId: id, name: 'Desk News', kind: 'NewsReport' }]);
      expect(idFallbacks).toEqual([]);
      expect(nav).not.toHaveBeenCalled();
      expect(responseInit.status).toBeUndefined();
      expect(fixture.nativeElement.textContent).toContain('Bulletin');
      expect(fixture.nativeElement.textContent).not.toContain('News report not found');
    });

    it('asks the Api for the nested show item page details on the server, and the plain item for a desk report', async () => {
      const server = await render(NewsReportComponent, {
        path: `/news/Desk%20News/Night%20Brief/${shortId}`,
        params: { slug: 'Desk News', show: 'Night Brief', query: shortId },
        episode: underShow(),
        platform: 'server',
        responseInit: { headers: new Headers() },
      });
      expect(server.kvLookups).toEqual([{ episodeId: id, name: 'Desk News', show: 'Night Brief' }]);
      const desk = await render(NewsReportComponent, {
        path: `/news/Desk%20News/${shortId}`,
        params: { slug: 'Desk News', query: shortId },
        episode: hit({ contentKind: 'NewsReport', podcastName: 'Desk News', episodeTitle: 'Bulletin' }),
        platform: 'server',
        responseInit: { headers: new Headers() },
      });
      expect(desk.kvLookups).toEqual([{ episodeId: id, name: 'Desk News', show: undefined }]);
    });

    it('moves a desk-path link of a show report to the nested show path (browser replace)', async () => {
      const { nav } = await render(NewsReportComponent, {
        path: `/news/Desk%20News/${shortId}`,
        params: { slug: 'Desk News', query: shortId },
        episode: underShow(),
      });
      expect(String(nav.mock.calls[0][0])).toBe(`/news/Desk%20News/Night%20Brief/${shortId}`);
    });

    it('moves a desk-path link of a show report to the nested show path with an SSR 301', async () => {
      const responseInit: { status?: number; headers: Headers } = { headers: new Headers() };
      await render(NewsReportComponent, {
        path: `/news/Desk%20News/${shortId}`,
        params: { slug: 'Desk News', query: shortId },
        episode: underShow(),
        platform: 'server',
        responseInit,
      });
      expect(responseInit.status).toBe(301);
      expect(responseInit.headers.get('Location')).toBe(`/news/Desk%20News/Night%20Brief/${shortId}`);
    });

    it('moves a link under the wrong show to the report\'s own show path', async () => {
      const { nav } = await render(NewsReportComponent, {
        path: `/news/Desk%20News/Other%20Show/${shortId}`,
        params: { slug: 'Desk News', show: 'Other Show', query: shortId },
        episode: underShow(),
      });
      expect(String(nav.mock.calls[0][0])).toBe(`/news/Desk%20News/Night%20Brief/${shortId}`);
    });

    it('keeps a desk report on /news/{org}/{id} with no redirect', async () => {
      const { nav, fixture } = await render(NewsReportComponent, {
        path: `/news/Desk%20News/${shortId}`,
        params: { slug: 'Desk News', query: shortId },
        episode: hit({ contentKind: 'NewsReport', podcastName: 'Desk News', episodeTitle: 'Bulletin' }),
      });
      expect(nav).not.toHaveBeenCalled();
      expect(fixture.nativeElement.textContent).toContain('Bulletin');
    });

    it('treats a flat /news/{show}/{id} link as an organisation lookup that misses, then the existing id fallback canonicalises it to the nested path', async () => {
      const { lookedUp, idFallbacks, nav } = await render(NewsReportComponent, {
        path: `/news/Night%20Brief/${shortId}`,
        params: { slug: 'Night Brief', query: shortId },
        idHit: underShow(),
      });
      expect(lookedUp).toEqual([{ episodeId: id, name: 'Night Brief', kind: 'NewsReport' }]);
      expect(idFallbacks).toEqual([id]);
      expect(String(nav.mock.calls[0][0])).toBe(`/news/Desk%20News/Night%20Brief/${shortId}`);
    });

    it('points the not-found link of a show report at that show\'s hub, and a desk report at the organisation hub', async () => {
      const show = await render(NewsReportComponent, {
        path: `/news/Desk%20News/Night%20Brief/${shortId}`,
        params: { slug: 'Desk News', show: 'Night Brief', query: shortId },
      });
      expect(show.fixture.nativeElement.querySelector('#cta-button a').getAttribute('href')).toBe('/news/Desk%20News/Night%20Brief');
      const desk = await render(NewsReportComponent, {
        path: `/news/Desk%20News/${shortId}`,
        params: { slug: 'Desk News', query: shortId },
      });
      expect(desk.fixture.nativeElement.querySelector('#cta-button a').getAttribute('href')).toBe('/news/Desk%20News');
    });
  });
});
