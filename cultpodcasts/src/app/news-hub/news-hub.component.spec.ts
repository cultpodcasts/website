import { TestBed } from '@angular/core/testing';
import { AuthServiceWrapper } from '../auth-service-wrapper.class';
import { provideZonelessChangeDetection } from '@angular/core';
import { provideRouter, ActivatedRoute } from '@angular/router';
import { DeferBlockState } from '@angular/core/testing';
import { BehaviorSubject, of } from 'rxjs';
import { NewsHubComponent } from './news-hub.component';
import { ODataService } from '../odata.service';
import { PlayerService } from '../player.service';
import { SeoService } from '../seo.service';
import { IPageDetails } from '../page-details.interface';

const showId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

describe('NewsHubComponent (nested routes, RPP #1652)', () => {
  let searches: { filter?: string; search?: string; searchFields?: string }[];
  let listed: { filter?: string }[];
  let titles: string[];
  let params: BehaviorSubject<{ slug: string; show?: string }>;

  type Shows = Record<string, Record<string, { id: string; name: string }>>;

  function report(overrides: Record<string, unknown> = {}) {
    return {
      id: 'report-1',
      title: 'Bulletin',
      seriesName: 'Desk',
      description: 'Lead',
      release: new Date('2026-01-02T00:00:00Z'),
      duration: '00:05:00',
      contentKind: 'NewsReport',
      ...overrides,
    };
  }

  /**
   * `/search` as the hub components see it, keyed by organisation: the show probe (a full-text search of the
   * segment's words inside one organisation), the shows strip (that organisation's show reports) and the list.
   */
  function configure(opts: { shows: Shows }) {
    searches = [];
    listed = [];
    titles = [];
    TestBed.configureTestingModule({
      imports: [NewsHubComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([]),
        { provide: AuthServiceWrapper, useValue: { roles: of([]) } },
        {
          provide: ActivatedRoute,
          useValue: {
            params,
            fragment: of(null),
            get snapshot() {
              return { params: params.value, queryParams: {}, fragment: null };
            },
          },
        },
        {
          provide: ODataService,
          useValue: {
            getEntities: (_url: string, request: { filter?: string; search?: string; searchFields?: string }) => {
              searches.push(request);
              const organisation = /seriesName eq '([^']*)'/.exec(request.filter ?? '')?.[1] ?? '';
              const catalogue = opts.shows[organisation] ?? {};
              const asReport = (show: { id: string; name: string }) =>
                report({ seriesName: organisation, newsShowId: show.id, newsShowName: show.name });
              const entities = request.searchFields
                ? [catalogue[request.search ?? '']].filter(Boolean).map(asReport)
                : Object.values(catalogue).map(asReport);
              return of({ status: 200, metadata: new Map<string, number>(), entities });
            },
            getEntitiesWithFacets: (_url: string, request: { filter?: string }) => {
              listed.push(request);
              return of({
                metadata: new Map<string, number>([['count', 1]]),
                entities: [report()],
                facets: { subjects: [] },
              });
            },
          },
        },
        { provide: PlayerService, useValue: { play: () => undefined, episode: () => undefined, mode: () => 'dock', isQueuedId: () => false, queuedKeys: () => new Set<string>() } },
        {
          provide: SeoService,
          useValue: {
            AddMetaTags: (details: IPageDetails) => {
              if (details.title) {
                titles.push(details.title);
              }
            },
          },
        },
      ],
    });
  }

  const nightBrief: Shows = {
    Desk: {
      'Night Brief': { id: showId, name: 'Night Brief' },
      'night brief': { id: showId, name: 'Night Brief' },
    },
  };

  async function settle(fixture: ReturnType<typeof TestBed.createComponent<NewsHubComponent>>) {
    // The lookup is promise-based work Angular does not track: let it settle between change detections.
    for (let i = 0; i < 3; i++) {
      fixture.detectChanges();
      await fixture.whenStable();
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    fixture.detectChanges();
  }

  async function renderList(fixture: ReturnType<typeof TestBed.createComponent<NewsHubComponent>>) {
    const [hub] = await fixture.getDeferBlocks();
    await hub.render(DeferBlockState.Complete);
    await settle(fixture);
  }

  it('sets hub SEO on the shell and defers the lookup and the list', async () => {
    params = new BehaviorSubject<{ slug: string; show?: string }>({ slug: 'Desk' });
    configure({ shows: {} });
    const fixture = TestBed.createComponent(NewsHubComponent);
    fixture.detectChanges();
    expect(titles).toEqual(['Desk']);
    expect(searches).toHaveLength(0);
    expect(listed).toHaveLength(0);
    expect(fixture.nativeElement.querySelector('[aria-label="Loading news hub"]')).toBeTruthy();
  });

  it('serves /news/{outlet}: lists the organisation by series name with no show lookup, and the shows strip links to the nested show hubs', async () => {
    params = new BehaviorSubject<{ slug: string; show?: string }>({ slug: 'Desk' });
    configure({ shows: nightBrief });
    const fixture = TestBed.createComponent(NewsHubComponent);
    fixture.detectChanges();
    await renderList(fixture);
    expect(searches.some((request) => request.searchFields)).toBe(false);
    expect(listed).toHaveLength(1);
    expect(listed[0].filter).toBe("(contentKind eq 'NewsReport') and (seriesName eq 'Desk')");
    expect(fixture.nativeElement.textContent).toContain('Desk has 1 report');
    expect(fixture.nativeElement.textContent).toContain('Bulletin');
    const links = [...fixture.nativeElement.querySelectorAll('app-news-organisation-shows a')]
      .map((link) => (link as HTMLAnchorElement).getAttribute('href'));
    expect(links).toEqual(['/news/Desk/Night%20Brief']);
  });

  it('serves /news/{outlet}/{show}: lists only that show by newsShowId, with the show tab title, no strip and a Part-of link to the organisation', async () => {
    params = new BehaviorSubject<{ slug: string; show?: string }>({ slug: 'Desk', show: 'Night Brief' });
    configure({ shows: nightBrief });
    const fixture = TestBed.createComponent(NewsHubComponent);
    fixture.detectChanges();
    expect(titles).toEqual(['Night Brief']);
    await renderList(fixture);
    expect(searches[0].filter).toBe("(contentKind eq 'NewsReport') and (seriesName eq 'Desk') and (newsShowId ne null)");
    expect(searches[0].search).toBe('Night Brief');
    expect(listed).toHaveLength(1);
    expect(listed[0].filter).toBe(`(contentKind eq 'NewsReport') and (newsShowId eq '${showId}')`);
    expect(fixture.nativeElement.textContent).toContain('Night Brief has 1 report');
    expect(fixture.nativeElement.textContent).toContain('Part of Desk');
    expect(fixture.nativeElement.querySelector('.browse-parent a').getAttribute('href')).toBe('/news/Desk');
    expect(fixture.nativeElement.querySelector('app-news-organisation-shows')).toBeNull();
  });

  it('serves a lower-case show segment as the show and retitles the tab with the show name', async () => {
    params = new BehaviorSubject<{ slug: string; show?: string }>({ slug: 'Desk', show: 'night brief' });
    configure({ shows: nightBrief });
    const fixture = TestBed.createComponent(NewsHubComponent);
    fixture.detectChanges();
    await renderList(fixture);
    expect(listed.at(-1)?.filter).toBe(`(contentKind eq 'NewsReport') and (newsShowId eq '${showId}')`);
    expect(fixture.nativeElement.textContent).toContain('Night Brief has 1 report');
    // The shell titles the tab with the raw segment; the resolved show then retitles it with its own name.
    expect(titles).toEqual(['night brief', 'Night Brief']);
  });

  it('leaves the shell title alone when the show segment already is the show name, and for an organisation', async () => {
    params = new BehaviorSubject<{ slug: string; show?: string }>({ slug: 'Desk', show: 'Night Brief' });
    configure({ shows: nightBrief });
    const show = TestBed.createComponent(NewsHubComponent);
    show.detectChanges();
    await renderList(show);
    expect(titles).toEqual(['Night Brief']);
    TestBed.resetTestingModule();
    params = new BehaviorSubject<{ slug: string; show?: string }>({ slug: 'Desk' });
    configure({ shows: nightBrief });
    const organisation = TestBed.createComponent(NewsHubComponent);
    organisation.detectChanges();
    await renderList(organisation);
    expect(titles).toEqual(['Desk']);
  });

  it('shows an empty not-found hub, never the organisation list, for a show the organisation does not have', async () => {
    params = new BehaviorSubject<{ slug: string; show?: string }>({ slug: 'Other', show: 'Night Brief' });
    configure({ shows: nightBrief });
    const fixture = TestBed.createComponent(NewsHubComponent);
    fixture.detectChanges();
    await renderList(fixture);
    expect(listed).toHaveLength(0);
    expect(fixture.nativeElement.querySelector('app-series-hub')).toBeNull();
    expect(fixture.nativeElement.textContent).toContain('Other has no show named "Night Brief"');
    expect(fixture.nativeElement.querySelector('.browse-empty a').getAttribute('href')).toBe('/news/Other');
    expect(titles).toEqual(['Night Brief']);
  });

  it('drops the flat show route: a show name in the outlet position is an organisation lookup, never a show', async () => {
    params = new BehaviorSubject<{ slug: string; show?: string }>({ slug: 'Night Brief' });
    configure({ shows: nightBrief });
    const fixture = TestBed.createComponent(NewsHubComponent);
    fixture.detectChanges();
    await renderList(fixture);
    expect(searches.some((request) => request.searchFields)).toBe(false);
    expect(listed.map((request) => request.filter)).toEqual(["(contentKind eq 'NewsReport') and (seriesName eq 'Night Brief')"]);
    expect(fixture.nativeElement.querySelector('.browse-parent')).toBeNull();
  });

  it('loads the list once, after the show is resolved, and never with the wrong filter first', async () => {
    params = new BehaviorSubject<{ slug: string; show?: string }>({ slug: 'Desk', show: 'Night Brief' });
    configure({ shows: nightBrief });
    const fixture = TestBed.createComponent(NewsHubComponent);
    fixture.detectChanges();
    await renderList(fixture);
    expect(listed.map((request) => request.filter)).toEqual([
      `(contentKind eq 'NewsReport') and (newsShowId eq '${showId}')`,
    ]);
  });

  it('re-resolves when the route moves from an organisation to one of its shows', async () => {
    params = new BehaviorSubject<{ slug: string; show?: string }>({ slug: 'Desk' });
    configure({ shows: nightBrief });
    const fixture = TestBed.createComponent(NewsHubComponent);
    fixture.detectChanges();
    await renderList(fixture);
    params.next({ slug: 'Desk', show: 'Night Brief' });
    await settle(fixture);
    expect(listed.at(-1)?.filter).toBe(`(contentKind eq 'NewsReport') and (newsShowId eq '${showId}')`);
    expect(titles).toEqual(['Desk', 'Night Brief']);
  });
});
