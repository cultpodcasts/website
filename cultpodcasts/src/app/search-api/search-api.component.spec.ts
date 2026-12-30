import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, ActivatedRoute, Params, Router } from '@angular/router';
import { provideZonelessChangeDetection } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { BehaviorSubject, NEVER, of, throwError, Subject } from 'rxjs';
import { ScrollDispatcher } from '@angular/cdk/scrolling';
import { SearchApiComponent } from './search-api.component';
import { ODataService } from '../odata.service';
import { SiteService } from '../site.service';
import { AuthServiceWrapper } from '../auth-service-wrapper.class';
import { PlayerService } from '../player.service';
import { InfiniteScrollStrategy } from '../infinite-scroll-strategy';

interface SearchCall {
  filter?: string;
  facets?: string[];
  top?: number;
}

function namedField(property: string): HttpErrorResponse {
  return new HttpErrorResponse({
    status: 400,
    statusText: 'Bad Request',
    error: { error: { message: `Could not find a property named '${property}' on type 'search.document'.` } },
  });
}

function opaqueEmpty400(): HttpErrorResponse {
  return new HttpErrorResponse({ status: 400, statusText: 'Bad Request', error: {} });
}

function serverError(): HttpErrorResponse {
  return new HttpErrorResponse({ status: 500, statusText: 'Server Error', error: { message: 'timeout' } });
}

function searchPage(contentKind: { value: string; count: number }[] = []) {
  return {
    metadata: new Map<string, number>([['count', 0]]),
    entities: [],
    facets: { podcastName: [], seriesName: [], subjects: [], lang: [], contentKind },
  };
}

type ScriptStep = 'opaque' | 'series' | 'kind' | 'server' | 'busy' | 'ok';

describe('SearchApiComponent', () => {
  let fixture: ComponentFixture<SearchApiComponent>;
  let calls: SearchCall[];
  /** #662: facet-only searches (top 0) for the Shows chips without films. */
  let facetCalls: SearchCall[];
  let facetPage: unknown;
  let facetFails: boolean;
  let script: ScriptStep[];
  let page = searchPage();
  let queryParams$: BehaviorSubject<Params>;
  let fragment$: BehaviorSubject<string | null>;
  let navigate: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    calls = [];
    facetCalls = [];
    facetPage = undefined;
    facetFails = false;
    queryParams$ = new BehaviorSubject<Params>({});
    fragment$ = new BehaviorSubject<string | null>(null);
    script = ['ok'];
    page = searchPage();
    await TestBed.configureTestingModule({
      imports: [SearchApiComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { params: of({ query: 'hello' }), queryParams: queryParams$, fragment: fragment$ } },
        { provide: AuthServiceWrapper, useValue: { roles: of([]), isSignedIn: of(false) } },
        { provide: SiteService, useValue: { setQuery: () => undefined, setPodcast: () => undefined, setSubject: () => undefined, setFilter: () => undefined, getSiteData: () => ({ query: '' }) } },
        {
          provide: ODataService,
          useValue: {
            getEntitiesWithFacets: (_url: string, request: SearchCall) => {
              if (request.top === 0) {
                facetCalls.push(request);
                return facetFails ? throwError(() => serverError()) : of(facetPage ?? page);
              }
              calls.push(request);
              const next = script.shift() ?? 'ok';
              if (next === 'opaque') {
                return throwError(() => opaqueEmpty400());
              }
              if (next === 'series') {
                return throwError(() => namedField('seriesName'));
              }
              if (next === 'kind') {
                return throwError(() => namedField('contentKind'));
              }
              if (next === 'busy') {
                return throwError(() => new HttpErrorResponse({ status: 503, statusText: 'Service Unavailable' }));
              }
              if (next === 'server') {
                return throwError(() => serverError());
              }
              return of(page);
            },
          },
        },
        { provide: PlayerService, useValue: { episode: () => undefined, mode: () => 'dock', play: () => undefined, isQueuedId: () => false } },
        { provide: ScrollDispatcher, useValue: { scrolled: () => NEVER } },
        { provide: InfiniteScrollStrategy, useClass: InfiniteScrollStrategy },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(SearchApiComponent);
    navigate = vi.fn().mockResolvedValue(true);
    TestBed.inject(Router).navigate = navigate as unknown as Router['navigate'];
  });

  function facetsOf(request: SearchCall): string {
    return (request.facets ?? []).join(' ');
  }

  it('filters a podcast chip with the latched live field', () => {
    script = ['series', 'ok'];
    fixture.detectChanges();
    fixture.componentInstance.togglePodcast('Show A');

    expect(facetsOf(calls[0])).toContain('seriesName');
    expect(facetsOf(calls[1])).toContain('podcastName,count:1000');
    expect(calls[2].filter).toContain("search.in(podcastName, 'Show A'");
    expect(facetsOf(calls[2])).toContain('podcastName,count:1000');
    expect(calls).toHaveLength(3);
  });

  it('keeps seriesName on a podcast chip when the first search fails for another reason', () => {
    script = ['server'];
    fixture.detectChanges();
    fixture.componentInstance.togglePodcast('Show A');

    expect(calls).toHaveLength(2);
    expect(facetsOf(calls[0])).toContain('seriesName');
    expect(calls[1].filter).toContain("search.in(seriesName, 'Show A'");
    expect(fixture.nativeElement.textContent).toContain('Something went wrong');
  });

  it('clears the live-field latch when the retry fails so the next search uses seriesName', () => {
    script = ['series', 'server'];
    fixture.detectChanges();
    fixture.componentInstance.toggleSubject('Topic');

    expect(facetsOf(calls[0])).toContain('seriesName');
    expect(facetsOf(calls[1])).toContain('podcastName,count:1000');
    expect(facetsOf(calls[2])).toContain('seriesName');
    expect(facetsOf(calls[2])).not.toContain('podcastName');
  });

  it('drops a missing contentKind facet and does not latch the series field', () => {
    script = ['kind', 'ok'];
    fixture.detectChanges();

    expect(facetsOf(calls[0])).toContain('contentKind');
    expect(facetsOf(calls[0])).toContain('seriesName');
    expect(facetsOf(calls[1])).not.toContain('contentKind');
    expect(facetsOf(calls[1])).toContain('seriesName');
    expect(facetsOf(calls[1])).not.toContain('podcastName');
    expect(calls[1].filter ?? '').not.toContain('contentKind');
    expect(fixture.nativeElement.textContent).not.toContain('Something went wrong');
  });

  it('does not drop contentKind or latch podcastName on an opaque empty 400', () => {
    script = ['opaque'];
    fixture.detectChanges();

    expect(calls).toHaveLength(1);
    expect(facetsOf(calls[0])).toContain('contentKind');
    expect(facetsOf(calls[0])).toContain('seriesName');
    expect(facetsOf(calls[0])).not.toContain('podcastName');
    expect(fixture.nativeElement.textContent).toContain('Something went wrong');
  });

  it('keeps every kind pill after one kind is selected', () => {
    page = searchPage([
      { value: 'Episode', count: 4 },
      { value: 'Film', count: 2 },
      { value: 'TvShowEpisode', count: 1 },
    ]);
    fixture.detectChanges();

    page = searchPage([{ value: 'Film', count: 2 }]);
    fixture.componentInstance.toggleKind('Film');
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('All');
    expect(text).toContain('Podcast');
    expect(text).toContain('Film');
    expect(text).toContain('TV');
    expect(calls.at(-1)?.filter).toContain("search.in(contentKind, 'Film'");
  });

  it('asks for results only on a further page and keeps the chips (#907)', async () => {
    page = searchPage([{ value: 'Episode', count: 2 }, { value: 'Film', count: 1 }]);
    page.facets.seriesName = [{ value: 'Show A', count: 2 }] as never;
    page.facets.subjects = [{ value: 'Topic', count: 3 }] as never;
    fixture.detectChanges();
    await fixture.whenStable();
    const chips = () => [...(fixture.nativeElement as HTMLElement).querySelectorAll('.browse-pill')]
      .map((pill) => pill.textContent!.trim());
    const before = chips();
    expect(before).toContain('Show A');

    // What a real reply to a request with no facets holds.
    page = { ...searchPage(), facets: {} } as never;
    fixture.componentInstance.execSearch(false, undefined, { podcasts: false, subjects: false });
    await fixture.whenStable();

    expect(calls).toHaveLength(2);
    expect(calls[0].facets).toHaveLength(4);
    expect(calls[1].facets).toEqual([]);
    expect(chips()).toEqual(before);
  });

  describe('#662 films are not filterable by show', () => {
    function filmsPage(seriesName: { value: string; count: number }[]) {
      return {
        metadata: new Map<string, number>([['count', 10]]),
        entities: [],
        facets: {
          seriesName,
          subjects: [],
          contentKind: [{ value: 'Episode', count: 7 }, { value: 'Film', count: 3 }],
        },
      } as unknown as ReturnType<typeof searchPage>;
    }

    function showsRow(): HTMLElement | null {
      return fixture.nativeElement.querySelector('[aria-label="Filter by podcast"]');
    }

    beforeEach(() => {
      // The main search counts the films' uploader ("Film Uploader") as a show.
      page = filmsPage([{ value: 'Film Uploader', count: 3 }, { value: 'Show A', count: 7 }]);
      facetPage = filmsPage([{ value: 'Show A', count: 7 }]);
    });

    it('under All, takes the Shows chips from a facet-only search without films', () => {
      fixture.detectChanges();

      expect(facetCalls).toHaveLength(1);
      expect(facetCalls[0].filter).toBe("contentKind ne 'Film'");
      expect(facetCalls[0].facets).toEqual(['seriesName,count:1000,sort:count']);
      const chips = showsRow()?.textContent ?? '';
      expect(chips).toContain('Show A');
      expect(chips).not.toContain('Film Uploader');
    });

    it('keeps the query filter on the facet-only search', () => {
      queryParams$.next({ filter: "subjects/any(s: s eq 'Topic')" });
      fixture.detectChanges();

      expect(facetCalls.at(-1)?.filter).toBe("subjects/any(s: s eq 'Topic') and contentKind ne 'Film'");
    });

    it('a Shows chip excludes films from the results', () => {
      fixture.detectChanges();
      fixture.componentInstance.togglePodcast('Show A');

      expect(calls.at(-1)?.filter).toBe("(search.in(seriesName, 'Show A', '£') and contentKind ne 'Film')");
    });

    it('with Kind = Film, there is no Shows row and no facet-only search', () => {
      fixture.detectChanges();
      const before = facetCalls.length;
      page = filmsPage([{ value: 'Film Uploader', count: 3 }]);

      fixture.componentInstance.toggleKind('Film');
      fixture.detectChanges();

      expect(facetCalls).toHaveLength(before);
      expect(showsRow()).toBeNull();
    });

    it('with films among several kinds, still drops the films from the Shows chips', () => {
      fixture.detectChanges();
      fixture.componentInstance.toggleKind('Episode');
      fixture.componentInstance.toggleKind('Film');
      fixture.detectChanges();

      expect(facetCalls.at(-1)?.filter).toBe("search.in(contentKind, 'Episode£Film', '£') and contentKind ne 'Film'");
      expect(showsRow()?.textContent ?? '').not.toContain('Film Uploader');
    });

    it('makes no facet-only search when the results have no films', () => {
      page = searchPage([{ value: 'Episode', count: 4 }]);
      fixture.detectChanges();

      expect(facetCalls).toHaveLength(0);
    });

    it('falls back to the main facets if the facet-only search fails', () => {
      facetFails = true;
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      fixture.detectChanges();

      expect(facetCalls).toHaveLength(1);
      expect(showsRow()?.textContent ?? '').toContain('Show A');
      expect(fixture.nativeElement.textContent).not.toContain('Something went wrong');
    });

    it('leaves contentKind out of the Shows filter when the index has no contentKind', () => {
      script = ['kind', 'ok'];
      fixture.detectChanges();
      fixture.componentInstance.togglePodcast('Show A');

      expect(calls.at(-1)?.filter).toBe("search.in(seriesName, 'Show A', '£')");
      expect(facetCalls).toHaveLength(0);
    });
  });

  describe('filters in the URL', () => {
    function chipsPage() {
      return {
        metadata: new Map<string, number>([['count', 3]]),
        entities: [],
        facets: {
          seriesName: [{ value: 'Show A', count: 2 }, { value: 'Show B', count: 1 }],
          subjects: [{ value: 'Topic X', count: 2 }, { value: 'Topic Y', count: 1 }],
          contentKind: [{ value: 'Episode', count: 2 }, { value: 'Film', count: 1 }],
        },
      };
    }

    function lastFragment(): string | undefined {
      return navigate.mock.calls.at(-1)?.[1]?.fragment;
    }

    beforeEach(() => {
      page = chipsPage() as unknown as ReturnType<typeof searchPage>;
    });

    it('loads with no fragment and no extra search when there are no filters', () => {
      fixture.detectChanges();

      expect(calls).toHaveLength(1);
      expect(navigate).not.toHaveBeenCalled();
    });

    it('writes each chip click to the fragment as a new history entry, keeping the query string', () => {
      queryParams$.next({ sort: 'date-asc', page: '2' });
      fixture.detectChanges();
      const component = fixture.componentInstance;

      component.togglePodcast('Show A');
      expect(lastFragment()).toBe('show=Show A');
      expect(navigate.mock.calls.at(-1)?.[1]).toMatchObject({ queryParamsHandling: 'preserve', replaceUrl: false, scroll: 'manual' });

      component.toggleSubject('Topic X');
      component.toggleKind('Film');
      expect(lastFragment()).toBe('show=Show A&subject=Topic X&kind=Film');

      component.clearAllFilters();
      expect(lastFragment()).toBeUndefined();
      // Each click pushes; clearing to no fragment is pushed by duplicating the
      // filtered entry first (see writeUrlFragment), so the router call replaces.
      expect(navigate.mock.calls.map(([, extras]) => extras.replaceUrl)).toEqual([false, false, false, true]);

      // Nothing left to clear: no duplicate entry.
      component.clearAllFilters();
      component.clearPodcasts();
      expect(navigate).toHaveBeenCalledTimes(4);
    });

    it('restores each earlier selection on Back and the later one on Forward', () => {
      fixture.detectChanges();
      const component = fixture.componentInstance as unknown as SearchApiComponent & { podcasts: () => string[]; subjects: () => string[] };
      component.togglePodcast('Show A');
      component.toggleSubject('Topic X');
      expect(lastFragment()).toBe('show=Show A&subject=Topic X');
      navigate.mockClear();

      fragment$.next('show=Show A');
      expect(component.podcasts()).toEqual(['Show A']);
      expect(component.subjects()).toEqual([]);
      expect(calls.at(-1)?.filter).toContain("search.in(seriesName, 'Show A'");
      expect(calls.at(-1)?.filter).not.toContain('Topic X');

      fragment$.next(null);
      expect(component.podcasts()).toEqual([]);
      expect(calls.at(-1)?.filter ?? '').toBe('');

      fragment$.next('show=Show A&subject=Topic X');
      expect(component.subjects()).toEqual(['Topic X']);
      expect(calls.at(-1)?.filter).toContain('Topic X');
      expect(navigate).not.toHaveBeenCalled();
    });

    it('restores shows, subjects and kinds from a bookmarked fragment', () => {
      fragment$.next('show=Show A&subject=Topic X&kind=Film');
      fixture.detectChanges();

      expect(calls).toHaveLength(2);
      expect(calls[0].filter ?? '').toBe('');
      expect(calls[1].filter).toContain("search.in(seriesName, 'Show A'");
      expect(calls[1].filter).toContain('Topic X');
      expect(calls[1].filter).toContain("search.in(contentKind, 'Film'");
      expect(navigate).not.toHaveBeenCalled();
      const text = fixture.nativeElement.textContent as string;
      expect(text).toContain('Show B');
      expect(text).toContain('Topic Y');
      expect(text).toContain('Clear filters');
    });

    it('ignores unknown values in the fragment and tidies it', () => {
      fragment$.next('show=Show A&show=Missing show&subject=Missing topic');
      fixture.detectChanges();

      expect(calls[1].filter).toContain("search.in(seriesName, 'Show A'");
      expect(calls[1].filter).not.toContain('Missing');
      expect(lastFragment()).toBe('show=Show A');
      expect(navigate.mock.calls.at(-1)?.[1]).toMatchObject({ replaceUrl: true });
    });

    it('searches once and tidies the URL when nothing in it is offered', () => {
      fragment$.next('show=Missing show');
      fixture.detectChanges();

      expect(calls).toHaveLength(1);
      expect(lastFragment()).toBeUndefined();
    });

    it('does not reload when the router echoes the URL the page wrote', () => {
      fixture.detectChanges();
      fixture.componentInstance.togglePodcast('Show A');
      const before = calls.length;

      fragment$.next('show=Show A');

      expect(calls.length).toBe(before);
    });

    it('keeps the filters when the sort changes', () => {
      fixture.detectChanges();
      fixture.componentInstance.togglePodcast('Show A');
      fixture.componentInstance.setSort('date-desc');

      expect(navigate.mock.calls.at(-1)).toEqual([
        ['/search', 'hello'],
        { queryParams: { sort: 'date-desc' }, fragment: 'show=Show A' },
      ]);
    });
  });

  describe('a busy search (#904)', () => {
    function tryAgain(): HTMLButtonElement | undefined {
      return [...(fixture.nativeElement as HTMLElement).querySelectorAll('button')]
        .find((b) => b.textContent?.trim() === 'Try again');
    }

    it('says search is busy, not that something went wrong, and tries again on request', async () => {
      script = ['busy', 'ok'];
      fixture.detectChanges();
      await fixture.whenStable();

      expect(fixture.nativeElement.textContent).toContain('Search is busy right now');
      expect(fixture.nativeElement.textContent).not.toContain('Something went wrong');

      tryAgain()!.click();
      await fixture.whenStable();

      expect(calls).toHaveLength(2);
      expect(calls[1]).toEqual(calls[0]);
      expect(fixture.nativeElement.textContent).not.toContain('Search is busy');
      expect(fixture.nativeElement.textContent).toContain('0 results');
    });
  });

  describe('a search that has been replaced, or a busy next page (#904)', () => {
    it('drops the earlier search when a newer one starts, and the newer one when the page goes', async () => {
      const sent: Subject<never>[] = [];
      const odata = TestBed.inject(ODataService) as unknown as Record<string, unknown>;
      odata['getEntitiesWithFacets'] = (() => {
        const request = new Subject<never>();
        sent.push(request);
        return request;
      }) as never;
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.componentInstance.toggleSubject('Topic');

      expect(sent).toHaveLength(2);
      expect(sent[0].observed).toBe(false);
      expect(sent[1].observed).toBe(true);

      fixture.destroy();
      expect(sent[1].observed).toBe(false);
    });

    it('stops the next-page spinner when a fresh search replaces that page', async () => {
      const odata = TestBed.inject(ODataService) as unknown as Record<string, unknown>;
      fixture.detectChanges();
      await fixture.whenStable();
      odata['getEntitiesWithFacets'] = (() => new Subject<never>()) as never;
      const component = fixture.componentInstance as unknown as {
        isSubsequentLoading: { (): boolean; set(value: boolean): void };
        execSearch(initial: boolean): void;
      };
      component.isSubsequentLoading.set(true);
      component.execSearch(false);
      expect(component.isSubsequentLoading()).toBe(true);

      fixture.componentInstance.toggleSubject('Topic');

      expect(component.isSubsequentLoading()).toBe(false);
    });

    it('shows a busy next page below the results, where the reader is', async () => {
      const odata = TestBed.inject(ODataService) as unknown as Record<string, unknown>;
      fixture.detectChanges();
      await fixture.whenStable();
      odata['getEntitiesWithFacets'] = (() => throwError(() => new HttpErrorResponse({ status: 503 }))) as never;
      const component = fixture.componentInstance as unknown as {
        isSubsequentLoading: { set(value: boolean): void };
        execSearch(initial: boolean): void;
      };
      component.isSubsequentLoading.set(true);
      component.execSearch(false);
      await fixture.whenStable();

      const element = fixture.nativeElement as HTMLElement;
      const notices = element.querySelectorAll('app-search-busy-notice');
      expect(notices).toHaveLength(1);
      expect(element.querySelector('.browse-grid')!.compareDocumentPosition(notices[0]) & Node.DOCUMENT_POSITION_FOLLOWING)
        .toBeTruthy();
    });
  });

  describe('TV includes news-show episodes (website#924)', () => {
    const newsShows = "contentKind eq 'NewsReport' and newsShowId ne null";
    const tvChoice = `(search.in(contentKind, 'TvShowEpisode', '£') or (${newsShows}))`;

    function chips(): string[] {
      const row = (fixture.nativeElement as HTMLElement).querySelector('[aria-label="Filter by kind"]');
      return [...(row?.querySelectorAll('.browse-pill') ?? [])].map((chip) => chip.textContent!.trim());
    }

    beforeEach(() => {
      page = searchPage([{ value: 'Episode', count: 4 }, { value: 'NewsReport', count: 2 }]);
      (page.facets as { newsShowId?: unknown }).newsShowId = [{ value: 'show-id', count: 2 }];
    });

    it('shows the TV chip when only news-show episodes match, and searches them when it is chosen', () => {
      fixture.detectChanges();

      expect(chips()).toEqual(['All', 'Podcast', 'News', 'TV']);
      expect(calls).toHaveLength(1);
      expect(facetsOf(calls[0])).toContain('newsShowId,count:1');
      expect(facetCalls).toHaveLength(0);

      fixture.componentInstance.toggleKind('TvShowEpisode');

      expect(calls.at(-1)?.filter).toBe(tvChoice);
    });

    it('applies TV from a shared URL when only news-show episodes match', () => {
      fragment$.next('kind=TvShowEpisode');
      fixture.detectChanges();

      expect(calls.at(-1)?.filter).toBe(tvChoice);
    });
  });
});
