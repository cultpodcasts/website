import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, ActivatedRoute, Params, Router } from '@angular/router';
import { provideZonelessChangeDetection } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { BehaviorSubject, NEVER, Observable, of, throwError, Subject } from 'rxjs';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { ScrollDispatcher } from '@angular/cdk/scrolling';
import { SubjectApiComponent } from './subject-api.component';
import { ODataService } from '../odata.service';
import { SiteService } from '../site.service';
import { AuthServiceWrapper } from '../auth-service-wrapper.class';
import { PlayerService } from '../player.service';
import { InfiniteScrollStrategy } from '../infinite-scroll-strategy';
import { ALL_LANGUAGES_VALUE, ENGLISH_LANGUAGE_VALUE } from '../subject-language-filter';

interface SearchCall {
  filter?: string;
  facets?: string[];
  top?: number;
}

function unknownField(property: string): HttpErrorResponse {
  return new HttpErrorResponse({
    status: 400,
    statusText: 'Bad Request',
    error: { error: { message: `Could not find a property named '${property}' on type 'search.document'.` } },
  });
}

function serverError(): HttpErrorResponse {
  return new HttpErrorResponse({ status: 500, statusText: 'Server Error', error: { message: 'timeout' } });
}

function searchPage() {
  return {
    metadata: new Map<string, number>([['count', 1]]),
    entities: [],
    facets: { podcastName: [], seriesName: [{ value: 'Show A', count: 1 }], subjects: [], lang: [] },
  };
}

describe('SubjectApiComponent', () => {
  let fixture: ComponentFixture<SubjectApiComponent>;
  let calls: SearchCall[];
  let respond: (request: SearchCall) => Observable<unknown>;
  let queryParams$: BehaviorSubject<Params>;
  let fragment$: BehaviorSubject<string | null>;
  let navigate: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    TestBed.resetTestingModule();
    calls = [];
    respond = () => of(searchPage());
    queryParams$ = new BehaviorSubject<Params>({});
    fragment$ = new BehaviorSubject<string | null>(null);
    await TestBed.configureTestingModule({
      imports: [SubjectApiComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { params: of({ subjectName: 'Topic' }), queryParams: queryParams$, fragment: fragment$ } },
        { provide: AuthServiceWrapper, useValue: { roles: of([]), isSignedIn: of(false) } },
        { provide: SiteService, useValue: { setQuery: () => undefined, setPodcast: () => undefined, setSubject: () => undefined, setFilter: () => undefined, getSiteData: () => ({ query: '' }) } },
        { provide: ODataService, useValue: { getEntitiesWithFacets: (_url: string, request: SearchCall) => { calls.push(request); return respond(request); } } },
        { provide: PlayerService, useValue: { episode: () => undefined, mode: () => 'dock', play: () => undefined, isQueuedId: () => false } },
        { provide: ScrollDispatcher, useValue: { scrolled: () => NEVER } },
        { provide: InfiniteScrollStrategy, useClass: InfiniteScrollStrategy },
        { provide: MatDialog, useValue: { open: vi.fn() } },
        { provide: MatSnackBar, useValue: { open: vi.fn() } },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(SubjectApiComponent);
    navigate = vi.fn().mockResolvedValue(true);
    TestBed.inject(Router).navigate = navigate as unknown as Router['navigate'];
  });

  function textOf(request: SearchCall): string {
    return `${request.filter ?? ''} ${(request.facets ?? []).join(' ')}`;
  }

  it('retries the subject facet query once on the live field when seriesName is missing', () => {
    let missed = 0;
    respond = (request) => {
      if (textOf(request).includes('seriesName')) {
        missed++;
        return throwError(() => unknownField('seriesName'));
      }
      return of(searchPage());
    };

    fixture.detectChanges();

    expect(missed).toBe(1);
    expect(textOf(calls[0])).toContain('contentKind,count:10');
    expect(textOf(calls[0])).toContain('seriesName,count:1000');
    expect(textOf(calls[1])).toContain('podcastName,count:1000');
    expect(textOf(calls[1])).not.toContain('seriesName');
    expect(calls.some((call) => (call.facets ?? []).length === 0)).toBe(true);
  });

  describe('#662 films are not filterable by show', () => {
    const notFilm = "contentKind ne 'Film'";

    function isFilmFreeShowFacet(request: SearchCall): boolean {
      return (request.filter ?? '').endsWith(notFilm) && (request.facets ?? []).join() === 'seriesName,count:1000,sort:count';
    }

    function withFilms(seriesName: { value: string; count: number }[]) {
      return {
        ...searchPage(),
        metadata: new Map<string, number>([['count', 10]]),
        facets: {
          ...searchPage().facets,
          seriesName,
          contentKind: [{ value: 'Episode', count: 7 }, { value: 'Film', count: 3 }],
        },
      };
    }

    function showsRow(): HTMLElement | null {
      return (fixture.nativeElement as HTMLElement).querySelector('[aria-label="Filter by podcast"]');
    }

    let filmFreeFails: boolean;

    beforeEach(() => {
      filmFreeFails = false;
      // The subject's facets count the films' uploader ("Film Uploader") as a show.
      respond = (request) => {
        if (isFilmFreeShowFacet(request)) {
          return filmFreeFails ? throwError(() => serverError()) : of(withFilms([{ value: 'Show A', count: 7 }]));
        }
        return of(withFilms([{ value: 'Film Uploader', count: 3 }, { value: 'Show A', count: 7 }]));
      };
    });

    it('takes the subject-wide Shows chips from a facet-only search without films', () => {
      fixture.detectChanges();

      const filmFree = calls.filter(isFilmFreeShowFacet);
      expect(filmFree).toHaveLength(1);
      expect(filmFree[0].filter).toBe(`subjects/any(s: s eq 'Topic') and ${notFilm}`);
      expect(filmFree[0].top).toBe(0);
      expect(showsRow()?.textContent).toContain('Show A');
      expect(showsRow()?.textContent).not.toContain('Film Uploader');
    });

    it('with Kind = Film, there is no Shows row', () => {
      fixture.detectChanges();
      expect(showsRow()).not.toBeNull();

      fixture.componentInstance.toggleKind('Film');
      fixture.detectChanges();

      expect(showsRow()).toBeNull();
    });

    it('a Shows chip leaves films out of the results', () => {
      fixture.detectChanges();
      fixture.componentInstance.togglePodcast('Show A');

      const results = calls.filter((call) => (call.top ?? 0) > 0);
      expect(results.at(-1)?.filter).toContain(`search.in(seriesName, 'Show A', '£') and ${notFilm}`);
    });

    it('makes no facet-only search when the subject has no films', () => {
      respond = () => of(searchPage());
      fixture.detectChanges();

      expect(calls.filter(isFilmFreeShowFacet)).toHaveLength(0);
    });

    it('keeps the subject facets if the facet-only search fails', () => {
      filmFreeFails = true;
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      fixture.detectChanges();

      expect(showsRow()?.textContent).toContain('Show A');
      expect((fixture.nativeElement as HTMLElement).textContent).not.toContain('Something went wrong');
    });
  });

  it('offers Podcast, TV, News and Film and filters results by the chosen kind', () => {
    respond = () => of({
      ...searchPage(),
      facets: {
        ...searchPage().facets,
        contentKind: [
          { value: 'Episode', count: 4 },
          { value: 'TvShowEpisode', count: 1 },
          { value: 'NewsReport', count: 2 },
          { value: 'Film', count: 1 },
        ],
      },
    });

    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const kindFacet = root.querySelector('[aria-label="Filter by kind"]');
    expect(kindFacet?.textContent).toContain('Podcast');
    expect(kindFacet?.textContent).toContain('TV');
    expect(kindFacet?.textContent).toContain('News');
    expect(kindFacet?.textContent).toContain('Film');
    expect(root.querySelector('h2')?.textContent).toContain('1 episode');

    fixture.componentInstance.toggleKind('NewsReport');
    fixture.detectChanges();
    expect(root.querySelector('h2')?.textContent).toContain('1 result');
    expect(root.querySelector('h2')?.textContent).not.toContain('episode');

    fixture.componentInstance.togglePodcast('Show A');

    const results = calls.filter((call) => (call.top ?? 0) > 0);
    const resultFilter = results.at(-1)?.filter ?? '';
    expect(resultFilter).toContain("search.in(contentKind, 'NewsReport'");
    expect(resultFilter).toContain("search.in(seriesName, 'Show A'");
    const fragment = navigate.mock.calls.at(-1)?.[1]?.fragment as string;
    expect(fragment).toContain('kind=NewsReport');
    expect(fragment).toContain('show=Show A');
  });

  it('still loads the subject when the index has no contentKind field', () => {
    respond = (request) => {
      if ((request.facets ?? []).some((facet) => facet.startsWith('contentKind'))) {
        return throwError(() => unknownField('contentKind'));
      }
      return of(searchPage());
    };

    fixture.detectChanges();

    expect((fixture.nativeElement as HTMLElement).textContent).not.toContain('Something went wrong');
    expect((fixture.nativeElement as HTMLElement).querySelector('[aria-label="Filter by kind"]')).toBeNull();
    expect(calls.some((call) => (call.facets ?? []).some((facet) => facet.startsWith('contentKind')))).toBe(true);
    expect(calls.some((call) => !(call.facets ?? []).some((facet) => facet.startsWith('contentKind')))).toBe(true);
  });

  it('removes a bookmarked kind when contentKind is missing and keeps the live series name', () => {
    fragment$.next('kind=NewsReport');
    respond = (request) => {
      if ((request.facets ?? []).some((facet) => facet.startsWith('contentKind'))) {
        return throwError(() => unknownField('contentKind'));
      }
      return of(searchPage());
    };

    fixture.detectChanges();

    const root = fixture.nativeElement as HTMLElement;
    expect(root.textContent).not.toContain('Something went wrong');
    expect(root.querySelector('[aria-label="Filter by kind"]')).toBeNull();
    expect((calls[1].facets ?? []).join(' ')).toContain('seriesName,count:1000');
    expect((calls[1].facets ?? []).join(' ')).not.toContain('podcastName');
    expect((calls[1].facets ?? []).join(' ')).not.toContain('contentKind');
    expect(navigate).toHaveBeenCalled();
    expect((navigate.mock.calls.at(-1)?.[1]?.fragment as string | undefined) ?? '').not.toContain('kind=');
  });

  it('drops kind after a results query reports a missing contentKind and does not send it again', () => {
    let contentKindResultFailures = 0;
    respond = (request) => {
      if ((request.top ?? 0) > 0 && (request.filter ?? '').includes('contentKind')) {
        contentKindResultFailures++;
        return throwError(() => unknownField('contentKind'));
      }
      return of({
        ...searchPage(),
        facets: {
          ...searchPage().facets,
          contentKind: [
            { value: 'Episode', count: 4 },
            { value: 'NewsReport', count: 2 },
            { value: 'Film', count: 1 },
          ],
        },
      });
    };

    fixture.detectChanges();
    fixture.componentInstance.toggleKind('NewsReport');

    expect(contentKindResultFailures).toBe(1);
    const retry = calls.filter((call) => (call.top ?? 0) > 0).at(-1);
    expect(retry?.filter ?? '').not.toContain('contentKind');
    expect((navigate.mock.calls.at(-1)?.[1]?.fragment as string | undefined) ?? '').not.toContain('kind=');

    fixture.componentInstance.toggleKind('Film');

    const later = calls.filter((call) => (call.top ?? 0) > 0).at(-1);
    expect(later?.filter ?? '').not.toContain('contentKind');
    expect((later?.facets ?? []).join(' ')).toContain('seriesName');
    expect((later?.facets ?? []).join(' ')).not.toContain('podcastName');
  });

  it('rewrites the show filter and searches once when language facets fail on seriesName', () => {
    respond = (request) => {
      const facets = request.facets ?? [];
      const onlyLang = facets.length === 1 && facets[0].startsWith('lang');
      if (onlyLang && (request.filter ?? '').includes('seriesName')) {
        return throwError(() => unknownField('seriesName'));
      }
      return of(searchPage());
    };

    fixture.detectChanges();
    const beforeToggle = calls.length;
    fixture.componentInstance.togglePodcast('Show A');

    const retry = calls[calls.length - 1];
    expect(calls.length).toBe(beforeToggle + 2);
    expect(retry.filter).toContain("search.in(podcastName, 'Show A'");
    expect(retry.filter).not.toContain('seriesName');
    expect((retry.facets ?? []).join(' ')).toContain('podcastName');
  });

  it('does not latch the live field when language facets fail for another reason', () => {
    respond = (request) => {
      const facets = request.facets ?? [];
      const onlyLang = facets.length === 1 && facets[0].startsWith('lang');
      if (onlyLang && (request.filter ?? '').includes('seriesName')) {
        return throwError(() => serverError());
      }
      return of(searchPage());
    };

    fixture.detectChanges();
    fixture.componentInstance.togglePodcast('Show A');

    const followUp = calls[calls.length - 1];
    expect(followUp.filter).toContain("search.in(seriesName, 'Show A'");
    expect(calls.filter((call) => (call.filter ?? '').includes('podcastName'))).toEqual([]);
  });

  it('does not latch the live field when the facet query fails for another reason', () => {
    respond = () => throwError(() => serverError());

    fixture.detectChanges();

    expect(calls).toHaveLength(1);
    expect(textOf(calls[0])).toContain('seriesName');
    expect(fixture.nativeElement.textContent).toContain('Something went wrong');
  });

  describe('filters in the URL', () => {
    function languagePage() {
      return {
        metadata: new Map<string, number>([['count', 6]]),
        entities: [],
        facets: {
          seriesName: [{ value: 'Show A', count: 4 }, { value: 'Show B', count: 2 }],
          subjects: [],
          lang: [{ value: 'sw', count: 3 }, { value: 'ki', count: 2 }],
        },
      };
    }

    beforeEach(() => {
      respond = () => of(languagePage());
    });

    function resultFilter(): string {
      const results = calls.filter((call) => (call.top ?? 0) > 0);
      return results.at(-1)?.filter ?? '';
    }

    function lastFragment(): string | undefined {
      return navigate.mock.calls.at(-1)?.[1]?.fragment;
    }

    function activeLanguageChips(): string[] {
      const facet = (fixture.nativeElement as HTMLElement).querySelector('[aria-label="Filter by language"]');
      return [...(facet?.querySelectorAll('.browse-pill.is-active') ?? [])].map((chip) => chip.textContent!.trim());
    }

    it('loads the English default with no fragment', () => {
      fixture.detectChanges();

      expect(resultFilter()).toContain("(lang eq null or lang eq 'en')");
      expect(navigate).not.toHaveBeenCalled();
    });

    it('starts from just the clicked language on the first click', () => {
      fixture.detectChanges();
      expect(activeLanguageChips()).toEqual(['English']);
      fixture.componentInstance.toggleLanguage('sw');
      fixture.detectChanges();

      expect(resultFilter()).toContain("lang eq 'sw'");
      expect(resultFilter()).not.toContain('lang eq null');
      expect(lastFragment()).toBe('lang=sw');
      expect(navigate.mock.calls.at(-1)?.[0]).toEqual([]);
      // A user's filter change is its own history entry (Back returns to it).
      expect(navigate.mock.calls.at(-1)?.[1]).toMatchObject({ queryParamsHandling: 'preserve', replaceUrl: false, scroll: 'manual' });
      // One active chip, and not English (label text is owned by languageLabel).
      expect(activeLanguageChips()).toHaveLength(1);
      expect(activeLanguageChips()).not.toContain('English');
    });

    it('adds and removes languages after the first click, falling back to All', () => {
      fixture.detectChanges();
      const component = fixture.componentInstance;
      component.toggleLanguage('sw');
      component.toggleLanguage('ki');

      expect(resultFilter()).toContain("search.in(lang, 'sw,ki', ',')");
      expect(lastFragment()).toBe('lang=sw,ki');

      component.toggleLanguage('sw');
      expect(resultFilter()).toContain("lang eq 'ki'");
      expect(lastFragment()).toBe('lang=ki');

      component.toggleLanguage('ki');
      expect(resultFilter()).not.toContain('lang');
      expect(lastFragment()).toBe('lang=all');
    });

    it('keeps English only when English is clicked first, then adds', () => {
      fixture.detectChanges();
      const component = fixture.componentInstance;
      component.toggleLanguage(ENGLISH_LANGUAGE_VALUE);

      expect(resultFilter()).toContain("(lang eq null or lang eq 'en')");
      expect(navigate).not.toHaveBeenCalled();

      component.toggleLanguage('sw');
      expect(resultFilter()).toContain("search.in(lang, 'sw', ',')");
      expect(resultFilter()).toContain('lang eq null');
      expect(lastFragment()).toBe('lang=en,sw');
    });

    it('clears to every show and language, then starts afresh on the next language click', () => {
      fixture.detectChanges();
      const component = fixture.componentInstance;
      component.togglePodcast('Show A');
      component.toggleLanguage('sw');
      expect(lastFragment()).toBe('show=Show A&lang=sw');

      component.clearAllFilters();
      expect(lastFragment()).toBe('lang=all');
      expect(resultFilter()).not.toContain('Show A');
      expect(resultFilter()).not.toContain('lang');

      component.toggleLanguage('ki');
      expect(resultFilter()).toContain("lang eq 'ki'");
      expect(lastFragment()).toBe('lang=ki');
    });

    it('restores languages and shows from a bookmarked fragment and toggles from there', () => {
      fragment$.next('lang=sw,ki&show=Show A');
      fixture.detectChanges();

      expect(resultFilter()).toContain("search.in(seriesName, 'Show A'");
      expect(resultFilter()).toContain("search.in(lang, 'sw,ki', ',')");
      expect(navigate).not.toHaveBeenCalled();
      expect(fixture.nativeElement.textContent).toContain('Show B');

      fixture.componentInstance.toggleLanguage('ki');
      expect(resultFilter()).toContain("lang eq 'sw'");
      expect(lastFragment()).toBe('show=Show A&lang=sw');
    });

    it('restores a bookmarked kind and show, with the News chip active', () => {
      respond = () => of({
        ...languagePage(),
        facets: {
          ...languagePage().facets,
          contentKind: [
            { value: 'Episode', count: 4 },
            { value: 'NewsReport', count: 2 },
            { value: 'Film', count: 1 },
          ],
        },
      });
      fragment$.next('kind=NewsReport&show=Show A');
      fixture.detectChanges();

      expect(resultFilter()).toContain("search.in(contentKind, 'NewsReport'");
      expect(resultFilter()).toContain("search.in(seriesName, 'Show A'");
      const kindFacet = (fixture.nativeElement as HTMLElement).querySelector('[aria-label="Filter by kind"]');
      const active = [...(kindFacet?.querySelectorAll('.browse-pill.is-active') ?? [])].map((chip) => chip.textContent!.trim());
      expect(active).toContain('News');
      expect(fixture.nativeElement.textContent).toContain('Show B');
      expect(navigate).not.toHaveBeenCalled();
    });

    it('drops an unknown bookmarked kind and does not send it', () => {
      respond = () => of({
        ...languagePage(),
        facets: {
          ...languagePage().facets,
          contentKind: [
            { value: 'Episode', count: 4 },
            { value: 'NewsReport', count: 2 },
          ],
        },
      });
      fragment$.next('kind=NotAKind');
      fixture.detectChanges();

      expect(resultFilter()).not.toContain('NotAKind');
      expect(resultFilter()).not.toContain('contentKind');
      expect(navigate).toHaveBeenCalled();
      expect(lastFragment() ?? '').not.toContain('kind=');
      expect(lastFragment() ?? '').not.toContain('NotAKind');
    });

    it('ignores unknown shows and malformed languages in the fragment and tidies it', () => {
      queryParams$.next({ sort: 'date-asc' });
      fragment$.next('lang=<b>&show=Show A&show=Missing show');
      fixture.detectChanges();

      expect(resultFilter()).toContain("search.in(seriesName, 'Show A'");
      expect(resultFilter()).not.toContain('Missing show');
      expect(resultFilter()).toContain("(lang eq null or lang eq 'en')");
      expect(lastFragment()).toBe('show=Show A');
      // Tidying the URL replaces: no history entry of its own.
      expect(navigate.mock.calls.at(-1)?.[1]).toMatchObject({ queryParamsHandling: 'preserve', replaceUrl: true });

      // Malformed lang means untouched: the first click still starts afresh.
      fixture.componentInstance.toggleLanguage('sw');
      expect(resultFilter()).toContain("lang eq 'sw'");
    });

    it('drops restored languages the subject does not offer and tidies the fragment', () => {
      fragment$.next('lang=sw,zz');
      fixture.detectChanges();

      expect(resultFilter()).toContain("lang eq 'sw'");
      expect(resultFilter()).not.toContain('zz');
      expect(lastFragment()).toBe('lang=sw');
      expect(navigate).toHaveBeenCalledTimes(1);
      expect(navigate.mock.calls[0][1]).toMatchObject({ replaceUrl: true });
    });

    it('widens to All and says so in the fragment when no restored language is offered', () => {
      fragment$.next('lang=zz');
      fixture.detectChanges();

      expect(resultFilter()).not.toContain('lang');
      expect(lastFragment()).toBe('lang=all');
    });

    it('updates the fragment when a show change widens the language selection to All', () => {
      respond = (request) => (request.filter ?? '').includes('Show A') && (request.top ?? 0) === 0
        ? of({ ...languagePage(), metadata: new Map<string, number>([['count', 3]]), facets: { ...languagePage().facets, lang: [{ value: 'sw', count: 3 }] } })
        : of(languagePage());
      fixture.detectChanges();
      const component = fixture.componentInstance;
      component.toggleLanguage('ki');
      expect(lastFragment()).toBe('lang=ki');

      component.togglePodcast('Show A');

      expect(resultFilter()).not.toContain("lang eq 'ki'");
      expect(lastFragment()).toBe('show=Show A&lang=all');
    });

    it('pushes the user change, then replaces it when a show change widens the language to All', () => {
      respond = (request) => (request.filter ?? '').includes('Show A') && (request.top ?? 0) === 0
        ? of({ ...languagePage(), metadata: new Map<string, number>([['count', 3]]), facets: { ...languagePage().facets, lang: [{ value: 'sw', count: 3 }] } })
        : of(languagePage());
      fixture.detectChanges();
      const component = fixture.componentInstance;
      component.toggleLanguage('ki');
      navigate.mockClear();

      component.togglePodcast('Show A');

      expect(navigate.mock.calls.map(([, extras]) => [extras.fragment, extras.replaceUrl])).toEqual([
        ['show=Show A&lang=ki', false],
        ['show=Show A&lang=all', true],
      ]);
    });

    it('pushes no history entry when a filter action leaves the state unchanged', () => {
      fixture.detectChanges();
      const component = fixture.componentInstance;
      component.clearAllFilters();
      expect(navigate).toHaveBeenCalledTimes(1);
      expect(navigate.mock.calls[0][1]).toMatchObject({ fragment: 'lang=all', replaceUrl: false });

      component.clearAllFilters();
      component.selectLanguage(ALL_LANGUAGES_VALUE);
      component.clearPodcasts();

      expect(navigate).toHaveBeenCalledTimes(1);
    });

    it('restores each earlier selection on Back and the later one on Forward', () => {
      fixture.detectChanges();
      const component = fixture.componentInstance;
      component.toggleLanguage('sw');
      component.toggleLanguage('ki');
      expect(lastFragment()).toBe('lang=sw,ki');
      navigate.mockClear();

      // Back: the router emits the previous entry's fragment.
      fragment$.next('lang=sw');
      fixture.detectChanges();
      expect(resultFilter()).toContain("lang eq 'sw'");
      expect(resultFilter()).not.toContain('ki');
      expect(activeLanguageChips()).toHaveLength(1);

      // Back to the first entry: the untouched English default.
      fragment$.next(null);
      fixture.detectChanges();
      expect(resultFilter()).toContain("(lang eq null or lang eq 'en')");
      expect(activeLanguageChips()).toEqual(['English']);

      // Forward again.
      fragment$.next('lang=sw');
      fixture.detectChanges();
      expect(resultFilter()).toContain("lang eq 'sw'");

      // Restoring never writes history of its own.
      expect(navigate).not.toHaveBeenCalled();
    });

    it('treats the restored default as untouched, so the next click starts afresh', () => {
      fixture.detectChanges();
      const component = fixture.componentInstance;
      component.toggleLanguage('sw');
      fragment$.next(null);

      component.toggleLanguage('ki');

      expect(resultFilter()).toContain("lang eq 'ki'");
      expect(resultFilter()).not.toContain('lang eq null');
      expect(lastFragment()).toBe('lang=ki');
    });

    it('restores shows on Back and clears them on Forward to a selection without shows', () => {
      fixture.detectChanges();
      const component = fixture.componentInstance;
      component.togglePodcast('Show A');
      expect(lastFragment()).toBe('show=Show A');

      fragment$.next(null);
      expect(resultFilter()).not.toContain('Show A');

      fragment$.next('show=Show A');
      expect(resultFilter()).toContain("search.in(seriesName, 'Show A'");
    });

    it('does not reload when the router echoes the URL the page wrote', () => {
      fixture.detectChanges();
      fixture.componentInstance.toggleLanguage('sw');
      const before = calls.length;

      fragment$.next('lang=sw');

      expect(calls.length).toBe(before);
    });

    it('reloads with restored filters when the fragment is edited or navigated', () => {
      fixture.detectChanges();
      fixture.componentInstance.toggleLanguage('sw');

      fragment$.next('lang=all');

      expect(resultFilter()).not.toContain('lang');
    });

    it('keeps the filters when the sort changes', () => {
      fixture.detectChanges();
      fixture.componentInstance.toggleLanguage('sw');
      fixture.componentInstance.setSort('date-asc');

      expect(navigate.mock.calls.at(-1)).toEqual([
        ['/subject', 'Topic'],
        { queryParams: { sort: 'date-asc' }, fragment: 'lang=sw' },
      ]);
    });

    it('removes the fragment when the filters return to the default', () => {
      fixture.detectChanges();
      fixture.componentInstance.togglePodcast('Show A');
      expect(lastFragment()).toBe('show=Show A');

      fixture.componentInstance.togglePodcast('Show A');
      expect(lastFragment()).toBeUndefined();
    });

    it('selects only All from the All chip and keeps it bookmarkable', () => {
      fixture.detectChanges();
      fixture.componentInstance.selectLanguage(ALL_LANGUAGES_VALUE);

      expect(resultFilter()).not.toContain('lang');
      expect(lastFragment()).toBe('lang=all');
    });
  });

  describe('a busy search (#904)', () => {
    function tryAgain(): HTMLButtonElement | undefined {
      return [...(fixture.nativeElement as HTMLElement).querySelectorAll('button')]
        .find((b) => b.textContent?.trim() === 'Try again');
    }

    it('offers Try again instead of the generic error or "no results"', async () => {
      respond = () => throwError(() => new HttpErrorResponse({ status: 503, statusText: 'Service Unavailable' }));
      fixture.detectChanges();
      await fixture.whenStable();

      expect(fixture.nativeElement.textContent).toContain('Search is busy right now');
      expect(fixture.nativeElement.textContent).not.toContain('Something went wrong');
      expect(fixture.nativeElement.textContent).not.toContain('no results');

      respond = () => of(searchPage());
      tryAgain()!.click();
      await fixture.whenStable();

      expect(fixture.nativeElement.textContent).not.toContain('Search is busy');
      expect(fixture.nativeElement.textContent).toContain('Topic has 1');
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
      fixture.componentInstance.toggleKind('Film');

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
        execSearch(initial: boolean, subsequent: boolean): void;
      };
      component.isSubsequentLoading.set(true);
      component.execSearch(false, false);
      expect(component.isSubsequentLoading()).toBe(true);

      fixture.componentInstance.toggleKind('Film');

      expect(component.isSubsequentLoading()).toBe(false);
    });

    it('shows a busy next page below the results, where the reader is', async () => {
      const odata = TestBed.inject(ODataService) as unknown as Record<string, unknown>;
      fixture.detectChanges();
      await fixture.whenStable();
      odata['getEntitiesWithFacets'] = (() => throwError(() => new HttpErrorResponse({ status: 503 }))) as never;
      const component = fixture.componentInstance as unknown as {
        isSubsequentLoading: { set(value: boolean): void };
        execSearch(initial: boolean, subsequent: boolean): void;
      };
      component.isSubsequentLoading.set(true);
      component.execSearch(false, false);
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

    beforeEach(() => {
      respond = () => of({
        ...searchPage(),
        facets: {
          ...searchPage().facets,
          contentKind: [{ value: 'Episode', count: 4 }, { value: 'NewsReport', count: 2 }],
          newsShowId: [{ value: 'show-id', count: 2 }],
        },
      });
    });

    function resultFilter(): string {
      return calls.filter((call) => (call.top ?? 0) > 0).at(-1)?.filter ?? '';
    }

    function chips(): string[] {
      const row = (fixture.nativeElement as HTMLElement).querySelector('[aria-label="Filter by kind"]');
      return [...(row?.querySelectorAll('.browse-pill') ?? [])].map((chip) => chip.textContent!.trim());
    }

    it('shows the TV chip when only news-show episodes match, and searches them when it is chosen', () => {
      fixture.detectChanges();

      expect(chips()).toEqual(['All', 'Podcast', 'News', 'TV']);
      expect(textOf(calls[0])).toContain('newsShowId,count:1');
      // The facet search and the results search: nothing extra to find the TV chip.
      expect(calls).toHaveLength(2);

      fixture.componentInstance['toggleKind']('TvShowEpisode');

      expect(resultFilter()).toContain(` and ${tvChoice}`);
    });

    it('applies TV from a shared URL when only news-show episodes match', () => {
      fragment$.next('kind=TvShowEpisode');
      fixture.detectChanges();

      expect(resultFilter()).toContain(` and ${tvChoice}`);
    });
  });
});
