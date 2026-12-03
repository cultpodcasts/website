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

describe('NewsHubComponent', () => {
  let searches: { filter?: string; search?: string; searchFields?: string }[];
  let listed: { filter?: string }[];
  let titles: string[];
  let params: BehaviorSubject<{ slug: string }>;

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

  /** `/search` as the hub components see it: the show probe, the shows strip and the list. */
  function configure(opts: { shows: Record<string, { id: string; name: string }> }) {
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
              // The show probe is a full-text search of the slug's words; the shows strip is a filter.
              const show = request.searchFields ? opts.shows[request.search ?? ''] : undefined;
              const entities = show ? [report({ newsShowId: show.id, newsShowName: show.name })] : [];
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

  async function renderList(fixture: ReturnType<typeof TestBed.createComponent<NewsHubComponent>>) {
    const [hub] = await fixture.getDeferBlocks();
    await hub.render(DeferBlockState.Complete);
    // The slug lookup is promise-based work Angular does not track: let it settle between change detections.
    for (let i = 0; i < 3; i++) {
      fixture.detectChanges();
      await fixture.whenStable();
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    fixture.detectChanges();
  }

  it('sets hub SEO on the shell and defers the lookup and the list', async () => {
    params = new BehaviorSubject({ slug: 'Desk' });
    configure({ shows: {} });
    const fixture = TestBed.createComponent(NewsHubComponent);
    fixture.detectChanges();
    expect(titles).toEqual(['Desk']);
    expect(searches).toHaveLength(0);
    expect(listed).toHaveLength(0);
    expect(fixture.nativeElement.querySelector('[aria-label="Loading news hub"]')).toBeTruthy();
  });

  it('serves an organisation slug: lists the organisation by series name, shows and desk reports together', async () => {
    params = new BehaviorSubject({ slug: 'Desk' });
    configure({ shows: { 'Night Brief': { id: showId, name: 'Night Brief' } } });
    const fixture = TestBed.createComponent(NewsHubComponent);
    fixture.detectChanges();
    await renderList(fixture);
    expect(searches[0].search).toBe('Desk');
    expect(listed).toHaveLength(1);
    expect(listed[0].filter).toBe("(contentKind eq 'NewsReport') and (seriesName eq 'Desk')");
    expect(fixture.nativeElement.textContent).toContain('Desk has 1 report');
    expect(fixture.nativeElement.textContent).toContain('Bulletin');
  });

  it('serves a show slug: lists only that show by newsShowId, with no organisation list call', async () => {
    params = new BehaviorSubject({ slug: 'Night Brief' });
    configure({ shows: { 'Night Brief': { id: showId, name: 'Night Brief' } } });
    const fixture = TestBed.createComponent(NewsHubComponent);
    fixture.detectChanges();
    expect(titles).toEqual(['Night Brief']);
    await renderList(fixture);
    expect(listed).toHaveLength(1);
    expect(listed[0].filter).toBe(`(contentKind eq 'NewsReport') and (newsShowId eq '${showId}')`);
    expect(fixture.nativeElement.textContent).toContain('Night Brief has 1 report');
    expect(fixture.nativeElement.textContent).toContain('Part of Desk');
    expect(fixture.nativeElement.querySelector('app-news-organisation-shows')).toBeNull();
  });

  it('serves a lower-case slug as the show and headlines it with the show name', async () => {
    params = new BehaviorSubject({ slug: 'night-brief' });
    configure({ shows: { 'night brief': { id: showId, name: 'Night Brief' } } });
    const fixture = TestBed.createComponent(NewsHubComponent);
    fixture.detectChanges();
    await renderList(fixture);
    expect(listed.at(-1)?.filter).toBe(`(contentKind eq 'NewsReport') and (newsShowId eq '${showId}')`);
    expect(fixture.nativeElement.textContent).toContain('Night Brief has 1 report');
    // The shell titles the tab with the raw slug; the resolved show then retitles it with its own name.
    expect(titles).toEqual(['night-brief', 'Night Brief']);
  });

  it('leaves the shell title alone when the slug already is the show name or an organisation', async () => {
    params = new BehaviorSubject({ slug: 'Night Brief' });
    configure({ shows: { 'Night Brief': { id: showId, name: 'Night Brief' } } });
    const fixture = TestBed.createComponent(NewsHubComponent);
    fixture.detectChanges();
    await renderList(fixture);
    expect(titles).toEqual(['Night Brief']);
  });

  it('loads the list once, after the slug is resolved, and never with the wrong filter first', async () => {
    params = new BehaviorSubject({ slug: 'Night Brief' });
    configure({ shows: { 'Night Brief': { id: showId, name: 'Night Brief' } } });
    const fixture = TestBed.createComponent(NewsHubComponent);
    fixture.detectChanges();
    await renderList(fixture);
    expect(listed.map((request) => request.filter)).toEqual([
      `(contentKind eq 'NewsReport') and (newsShowId eq '${showId}')`,
    ]);
  });

  it('re-resolves when the route moves from an organisation to a show', async () => {
    params = new BehaviorSubject({ slug: 'Desk' });
    configure({ shows: { 'Night Brief': { id: showId, name: 'Night Brief' } } });
    const fixture = TestBed.createComponent(NewsHubComponent);
    fixture.detectChanges();
    await renderList(fixture);
    params.next({ slug: 'Night Brief' });
    for (let i = 0; i < 3; i++) {
      fixture.detectChanges();
      await fixture.whenStable();
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    expect(listed.at(-1)?.filter).toBe(`(contentKind eq 'NewsReport') and (newsShowId eq '${showId}')`);
    expect(titles).toEqual(['Desk', 'Night Brief']);
  });
});
