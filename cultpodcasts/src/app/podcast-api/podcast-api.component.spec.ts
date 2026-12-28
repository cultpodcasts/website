import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, ActivatedRoute } from '@angular/router';
import { provideZonelessChangeDetection } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { NEVER, of, throwError, BehaviorSubject, Subject } from 'rxjs';
import { Router } from '@angular/router';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { ScrollDispatcher } from '@angular/cdk/scrolling';
import { CatalogueParentKind } from '../catalogue-parent-kind.enum';
import { IndexDialogComponent } from '../index-dialog/index-dialog.component';
import { PodcastApiComponent } from './podcast-api.component';
import { ODataService } from '../odata.service';
import { SiteService } from '../site.service';
import { AuthServiceWrapper } from '../auth-service-wrapper.class';
import { PlayerService } from '../player.service';
import { InfiniteScrollStrategy } from '../infinite-scroll-strategy';
import { SubmitSeriesResolveService } from '../submit-series-resolve.service';
import { SubmitUrlLookupService } from '../submit-url-lookup.service';

interface SearchCall {
  filter?: string;
  facets?: string[];
}

function unknownField(property = 'seriesName'): HttpErrorResponse {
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
    metadata: new Map<string, number>([['count', 0]]),
    entities: [],
    facets: { podcastName: [], subjects: [] },
  };
}

describe('PodcastApiComponent', () => {
  let fixture: ComponentFixture<PodcastApiComponent>;
  let calls: SearchCall[];
  let script: Array<'unknown' | 'server' | 'busy' | 'ok'>;
  let routeParams: BehaviorSubject<Record<string, string>>;
  let routeSnapshot: { fragment: string | null; params: Record<string, string>; queryParams: Record<string, string> };
  let routeFragment: BehaviorSubject<string | null>;
  let facetsPage: ReturnType<typeof searchPage>;

  beforeEach(async () => {
    calls = [];
    script = ['ok'];
    routeParams = new BehaviorSubject<Record<string, string>>({ podcastName: 'Show A' });
    routeSnapshot = { fragment: null, params: { podcastName: 'Show A' }, queryParams: {} };
    routeFragment = new BehaviorSubject<string | null>(null);
    facetsPage = searchPage();
    await TestBed.configureTestingModule({
      imports: [PodcastApiComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { params: routeParams.asObservable(), queryParams: of({}), fragment: routeFragment.asObservable(), snapshot: routeSnapshot } },
        { provide: AuthServiceWrapper, useValue: { roles: of([]), isSignedIn: of(false) } },
        { provide: SiteService, useValue: { setQuery: () => undefined, setPodcast: () => undefined, setSubject: () => undefined, setFilter: () => undefined, getSiteData: () => ({ query: '' }) } },
        {
          provide: ODataService,
          useValue: {
            getEntitiesWithFacets: (_url: string, request: SearchCall) => {
              calls.push(request);
              const next = script.shift() ?? 'ok';
              if (next === 'unknown') {
                return throwError(() => unknownField());
              }
              if (next === 'busy') {
                return throwError(() => new HttpErrorResponse({ status: 503, statusText: 'Service Unavailable' }));
              }
              if (next === 'server') {
                return throwError(() => serverError());
              }
              return of(facetsPage);
            },
          },
        },
        { provide: PlayerService, useValue: { episode: () => undefined, mode: () => 'dock', play: () => undefined, isQueuedId: () => false } },
        { provide: ScrollDispatcher, useValue: { scrolled: () => NEVER } },
        { provide: InfiniteScrollStrategy, useClass: InfiniteScrollStrategy },
        { provide: MatDialog, useValue: { open: vi.fn() } },
        { provide: MatSnackBar, useValue: { open: vi.fn() } },
        { provide: SubmitSeriesResolveService, useValue: {} },
        { provide: SubmitUrlLookupService, useValue: {} },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(PodcastApiComponent);
  });

  it('retries podcastName once when seriesName is an unknown field', () => {
    script = ['unknown', 'ok'];
    fixture.detectChanges();

    expect(calls[0].filter).toContain("(seriesName eq 'Show A')");
    expect(calls[1].filter).toContain("(podcastName eq 'Show A')");
    expect(calls).toHaveLength(2);
  });

  it('does not latch the live field when the podcast page fails for another reason', () => {
    script = ['server'];
    fixture.detectChanges();

    expect(calls).toHaveLength(1);
    expect(calls[0].filter).toContain("(seriesName eq 'Show A')");
    expect(fixture.nativeElement.textContent).toContain('Something went wrong');
  });

  it('clears the live-field latch when the retry fails so the next search uses seriesName', () => {
    script = ['unknown', 'server'];
    fixture.detectChanges();
    fixture.componentInstance.toggleSubject('Topic');

    expect(calls[0].filter).toContain("(seriesName eq 'Show A')");
    expect(calls[1].filter).toContain("(podcastName eq 'Show A')");
    expect(calls[2].filter).toContain("(seriesName eq 'Show A')");
    expect(calls[2].filter).not.toContain('podcastName');
  });

  it('afterClosed { transferred: true, targetKind: TvShow } navigates [\'/tv\', \'Show A\']', () => {
    fixture.detectChanges();
    const router = TestBed.inject(Router);
    const navigate = vi.spyOn(router, 'navigate');
    const dialog = TestBed.inject(MatDialog);
    vi.mocked(dialog.open).mockReturnValue({
      afterClosed: () => of({ transferred: true, targetKind: CatalogueParentKind.TvShow })
    } as ReturnType<MatDialog['open']>);

    fixture.componentInstance.editPodcast();

    expect(navigate).toHaveBeenCalledWith(['/tv', 'Show A']);
  });

  it('afterClosed { transferred: true, targetKind: NewsOrganisation } navigates [\'/news\', \'Show A\']', () => {
    fixture.detectChanges();
    const router = TestBed.inject(Router);
    const navigate = vi.spyOn(router, 'navigate');
    const dialog = TestBed.inject(MatDialog);
    vi.mocked(dialog.open).mockReturnValue({
      afterClosed: () => of({ transferred: true, targetKind: CatalogueParentKind.NewsOrganisation })
    } as ReturnType<MatDialog['open']>);

    fixture.componentInstance.editPodcast();

    expect(navigate).toHaveBeenCalledWith(['/news', 'Show A']);
  });

  it('Index opens the index dialog for the podcast name from results', () => {
    fixture.detectChanges();
    const dialog = TestBed.inject(MatDialog);
    vi.mocked(dialog.open).mockReturnValue({
      afterClosed: () => of(undefined)
    } as ReturnType<MatDialog['open']>);
    (fixture.componentInstance as unknown as { results: { set: (v: { podcastName: string }[]) => void } })
      .results.set([{ podcastName: 'Show A' }]);

    fixture.componentInstance.index();

    expect(dialog.open).toHaveBeenCalledWith(
      IndexDialogComponent,
      expect.objectContaining({ data: { kind: 'podcast', name: 'Show A' } })
    );
  });

  it('Index afterClosed alreadyRunning / timedOut snacks (no silent close)', () => {
    fixture.detectChanges();
    const dialog = TestBed.inject(MatDialog);
    const snackBar = TestBed.inject(MatSnackBar);
    (fixture.componentInstance as unknown as { results: { set: (v: { podcastName: string }[]) => void } })
      .results.set([{ podcastName: 'Show A' }]);

    vi.mocked(dialog.open).mockReturnValue({
      afterClosed: () => of({ alreadyRunning: true })
    } as ReturnType<MatDialog['open']>);
    fixture.componentInstance.index();
    expect(snackBar.open).toHaveBeenCalledWith(
      'Podcast indexing already running. Try again shortly.',
      'Ok',
      { duration: 10000 }
    );

    vi.mocked(snackBar.open).mockClear();
    vi.mocked(dialog.open).mockReturnValue({
      afterClosed: () => of({ timedOut: true })
    } as ReturnType<MatDialog['open']>);
    fixture.componentInstance.index();
    expect(snackBar.open).toHaveBeenCalledWith(
      'Podcast indexing ran out of time. Anything it saved will appear shortly; try again later.',
      'Ok',
      { duration: 10000 }
    );
  });

  describe('subject chips in the URL fragment', () => {
    let navigate: ReturnType<typeof vi.fn>;

    beforeEach(() => {
      facetsPage = {
        ...searchPage(),
        facets: { podcastName: [], subjects: [{ value: 'Topic X', count: 2 }, { value: 'Topic Y', count: 1 }] },
      } as unknown as ReturnType<typeof searchPage>;
      navigate = vi.fn().mockResolvedValue(true);
      TestBed.inject(Router).navigate = navigate as unknown as Router['navigate'];
    });

    it('writes subject clicks to the fragment as new history entries and keeps them on sort', () => {
      fixture.detectChanges();
      expect(navigate).not.toHaveBeenCalled();

      fixture.componentInstance.toggleSubject('Topic X');
      expect(navigate.mock.calls.at(-1)?.[1]).toMatchObject({
        fragment: 'subject=Topic X',
        queryParamsHandling: 'preserve',
        replaceUrl: false,
        scroll: 'manual',
      });

      fixture.componentInstance.setSort('date-asc');
      expect(navigate.mock.calls.at(-1)).toEqual([
        ['/podcast', 'Show A'],
        { queryParams: { sort: 'date-asc' }, fragment: 'subject=Topic X' },
      ]);
    });

    it('restores subjects from a bookmarked fragment after the unfiltered facets load', () => {
      routeSnapshot.fragment = 'subject=Topic Y&subject=Missing topic';
      routeFragment.next(routeSnapshot.fragment);
      fixture.detectChanges();

      expect(calls).toHaveLength(2);
      expect(calls[0].filter).toBe("(seriesName eq 'Show A')");
      expect(calls[1].filter).toContain('Topic Y');
      expect(calls[1].filter).not.toContain('Missing');
      expect(navigate.mock.calls.at(-1)?.[1]).toMatchObject({ fragment: 'subject=Topic Y', replaceUrl: true });
      const component = fixture.componentInstance as unknown as { facets: () => { subjects?: { value: string }[] }; subjects: () => string[] };
      expect(component.facets().subjects?.map(subject => subject.value)).toEqual(['Topic X', 'Topic Y']);
      expect(component.subjects()).toEqual(['Topic Y']);
    });

    /** Browser Back/Forward: the router updates the snapshot, then emits the fragment. */
    function travelTo(fragment: string | null): void {
      routeSnapshot.fragment = fragment;
      routeFragment.next(fragment);
    }

    it('restores each selection on Back and Forward without writing history', () => {
      fixture.detectChanges();
      const component = fixture.componentInstance as unknown as { subjects: () => string[] } & PodcastApiComponent;
      component.toggleSubject('Topic X');
      component.toggleSubject('Topic Y');
      travelTo('subject=Topic X&subject=Topic Y');
      navigate.mockClear();
      calls.length = 0;

      travelTo('subject=Topic X');
      expect(component.subjects()).toEqual(['Topic X']);
      expect(calls.at(-1)?.filter).toContain('Topic X');
      expect(calls.at(-1)?.filter).not.toContain('Topic Y');

      travelTo(null);
      expect(component.subjects()).toEqual([]);
      expect(calls.at(-1)?.filter).toBe("(seriesName eq 'Show A')");

      travelTo('subject=Topic X');
      expect(component.subjects()).toEqual(['Topic X']);
      expect(navigate).not.toHaveBeenCalled();
    });

    it('ignores the echo of its own write and a fragment that arrives with a new podcast', () => {
      fixture.detectChanges();
      fixture.componentInstance.toggleSubject('Topic X');
      const before = calls.length;

      travelTo('subject=Topic X');
      expect(calls.length).toBe(before);

      routeSnapshot.params = { podcastName: 'Show B' };
      travelTo('subject=Topic Y');
      expect(calls.length).toBe(before);
    });

    it('clears the fragment when a chip is toggled on and off before the router settles', () => {
      fixture.detectChanges();

      fixture.componentInstance.toggleSubject('Topic X');
      fixture.componentInstance.toggleSubject('Topic X');

      expect(navigate.mock.calls.map(call => call[1].fragment)).toEqual(['subject=Topic X', undefined]);
    });

    it('reloads from podcast-wide facets after a sort change, then reapplies the chips from the fragment', () => {
      fixture.detectChanges();
      fixture.componentInstance.toggleSubject('Topic X');
      const before = calls.length;

      routeSnapshot.fragment = 'subject=Topic X';
      routeFragment.next(routeSnapshot.fragment);
      routeParams.next({ podcastName: 'Show A' });

      expect(calls.slice(before).map(call => call.filter)).toEqual([
        "(seriesName eq 'Show A')",
        expect.stringContaining('Topic X'),
      ]);
    });

    it('searches once and clears the fragment when no restored subject is offered', () => {
      routeSnapshot.fragment = 'subject=Missing topic';
      routeFragment.next(routeSnapshot.fragment);
      fixture.detectChanges();

      expect(calls).toHaveLength(1);
      expect(navigate.mock.calls.at(-1)?.[1].fragment).toBeUndefined();
    });
  });

  describe('a busy search (#904)', () => {
    function tryAgain(): HTMLButtonElement | undefined {
      return [...(fixture.nativeElement as HTMLElement).querySelectorAll('button')]
        .find((b) => b.textContent?.trim() === 'Try again');
    }

    it('offers Try again instead of the generic error or "no results"', async () => {
      script = ['busy', 'ok'];
      fixture.detectChanges();
      await fixture.whenStable();

      expect(fixture.nativeElement.textContent).toContain('Search is busy right now');
      expect(fixture.nativeElement.textContent).not.toContain('Something went wrong');
      expect(fixture.nativeElement.textContent).not.toContain('no results');

      tryAgain()!.click();
      await fixture.whenStable();

      expect(calls).toHaveLength(2);
      expect(fixture.nativeElement.textContent).not.toContain('Search is busy');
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
      facetsPage = { ...searchPage(), metadata: new Map<string, number>([['count', 1]]) };
      fixture.detectChanges();
      await fixture.whenStable();
      odata['getEntitiesWithFacets'] = (() => new Subject<never>()) as never;
      const component = fixture.componentInstance as unknown as {
        isSubsequentLoading: { (): boolean; set(value: boolean): void };
        execSearch(reset: boolean, subsequent: boolean): void;
      };
      component.isSubsequentLoading.set(true);
      component.execSearch(false, false);
      expect(component.isSubsequentLoading()).toBe(true);

      fixture.componentInstance.toggleSubject('Topic');

      expect(component.isSubsequentLoading()).toBe(false);
    });

    it('shows a busy next page below the results, where the reader is', async () => {
      const odata = TestBed.inject(ODataService) as unknown as Record<string, unknown>;
      facetsPage = { ...searchPage(), metadata: new Map<string, number>([['count', 1]]) };
      fixture.detectChanges();
      await fixture.whenStable();
      odata['getEntitiesWithFacets'] = (() => throwError(() => new HttpErrorResponse({ status: 503 }))) as never;
      const component = fixture.componentInstance as unknown as {
        isSubsequentLoading: { set(value: boolean): void };
        execSearch(reset: boolean, subsequent: boolean): void;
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
});
