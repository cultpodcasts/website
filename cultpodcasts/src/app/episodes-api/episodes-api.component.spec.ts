import type { ApiEpisode } from '../api-episode.interface';
import { TestBed } from '@angular/core/testing';
import { wireApiEpisode } from '../api-episode.fixture';
import { PLATFORM_ID, provideZonelessChangeDetection } from '@angular/core';
import { ActivatedRoute, provideRouter } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { BehaviorSubject, of, throwError } from 'rxjs';
import { AuthServiceWrapper } from '../auth-service-wrapper.class';
import { SiteService } from '../site.service';
import { HeroCurationService } from '../hero-curation.service';
import { EditFilmDialogComponent } from '../edit-film-dialog/edit-film-dialog.component';
import { IndexDialogComponent } from '../index-dialog/index-dialog.component';
import { EpisodesApiComponent } from './episodes-api.component';
import { GuidService } from '../guid.service';
import { ContentKindDto } from '@cultpodcasts/contracts';

describe('EpisodesApiComponent (embedded)', () => {
  let http: HttpTestingController;
  let site: { setQuery: ReturnType<typeof vi.fn>; setPodcast: ReturnType<typeof vi.fn>; setSubject: ReturnType<typeof vi.fn> };
  let routeParams: BehaviorSubject<Record<string, string>>;
  let getToken: ReturnType<typeof vi.fn>;
  let getHero: ReturnType<typeof vi.fn>;
  let dialog: { open: ReturnType<typeof vi.fn> };
  let snackBar: { open: ReturnType<typeof vi.fn> };

  beforeEach(async () => {
    dialog = { open: vi.fn() };
    snackBar = { open: vi.fn() };
    site = { setQuery: vi.fn(), setPodcast: vi.fn(), setSubject: vi.fn() };
    getToken = vi.fn(() => of('tok'));
    getHero = vi.fn(() => Promise.resolve({ episodeIds: [], updatedAt: null }));
    routeParams = new BehaviorSubject<Record<string, string>>({ episodeIds: JSON.stringify(['route-id']) });
    await TestBed.configureTestingModule({
      imports: [EpisodesApiComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: ActivatedRoute, useValue: { params: routeParams } },
        { provide: AuthServiceWrapper, useValue: { roles: of(['Curator']), authService: { getAccessTokenSilently: getToken } } },
        { provide: SiteService, useValue: site },
        { provide: HeroCurationService, useValue: { getHeroCuration: getHero, toggleEpisode: vi.fn() } },
        { provide: MatDialog, useValue: dialog },
        { provide: MatSnackBar, useValue: snackBar },
      ],
    }).compileComponents();
    http = TestBed.inject(HttpTestingController);
  });

  const flushTicks = () => new Promise(r => setTimeout(r, 0));

  it('loads the episode ids passed as input instead of the route param, without resetting site state', async () => {
    const fixture = TestBed.createComponent(EpisodesApiComponent);
    fixture.componentRef.setInput('episodeIds', ['e1', 'e2']);
    fixture.componentRef.setInput('embedded', true);
    fixture.componentRef.setInput('heading', 'Ingested episodes');
    fixture.detectChanges();
    await flushTicks();
    const reqs = http.match(r => r.url.includes('/episode/'));
    expect(reqs.map(r => new URL(r.request.url).pathname)).toEqual(['/episode/e1', '/episode/e2']);
    expect(reqs[0].request.headers.get('Authorization')).toBe('Bearer tok');
    expect(site.setQuery).not.toHaveBeenCalled();
    expect((fixture.nativeElement as HTMLElement).querySelector('h2')?.textContent).toBe('Ingested episodes');
    expect((fixture.nativeElement as HTMLElement).querySelector('.curator-toolbar--embedded')).not.toBeNull();
  });

  it('reloads when the input ids change', async () => {
    const fixture = TestBed.createComponent(EpisodesApiComponent);
    fixture.componentRef.setInput('episodeIds', ['e1']);
    fixture.componentRef.setInput('embedded', true);
    fixture.detectChanges();
    await flushTicks();
    http.match(r => r.url.includes('/episode/'));
    fixture.componentRef.setInput('episodeIds', ['e1', 'e3']);
    fixture.detectChanges();
    await flushTicks();
    expect(http.match(r => r.url.includes('/episode/')).map(r => new URL(r.request.url).pathname)).toEqual(['/episode/e1', '/episode/e3']);
  });

  it('still uses the route param on /episodes', async () => {
    const fixture = TestBed.createComponent(EpisodesApiComponent);
    fixture.detectChanges();
    await flushTicks();
    expect(http.match(r => r.url.includes('/episode/')).map(r => new URL(r.request.url).pathname)).toEqual(['/episode/route-id']);
    expect(site.setQuery).toHaveBeenCalledWith(null);
  });

  const episodeReqs = () => http.match(r => r.url.includes('/episode/'));

  it('re-reads only the edited news outlet\'s cards after Edit News Outlet saves', async () => {
    const fixture = TestBed.createComponent(EpisodesApiComponent);
    fixture.componentRef.setInput('episodeIds', ['n1', 'p1']);
    fixture.componentRef.setInput('embedded', true);
    fixture.detectChanges();
    await flushTicks();
    const [newsReq, podcastReq] = episodeReqs();
    newsReq.flush({ id: 'n1', title: 'Synthetic headline', contentKind: 'NewsReport', parentName: 'Synthetic Desk', duration: '0:05:00', subjects: [] });
    podcastReq.flush({ id: 'p1', title: 'Synthetic episode', podcastName: 'Synthetic Desk', duration: '0:30:00', subjects: [] });
    await flushTicks();
    dialog.open.mockReturnValue({ afterClosed: () => of({ updated: true }) });

    fixture.componentInstance.editParent({ hub: 'news', name: 'Synthetic Desk' });
    await flushTicks();
    await flushTicks();

    expect(episodeReqs().map(r => new URL(r.request.url).pathname)).toEqual(['/episode/n1']);
    expect(snackBar.open).toHaveBeenCalledWith('News Outlet updated', 'Ok', { duration: 3000 });
  });

  it('does not re-read cards when the parent editor closes without a save', async () => {
    const fixture = TestBed.createComponent(EpisodesApiComponent);
    fixture.componentRef.setInput('episodeIds', ['n1']);
    fixture.componentRef.setInput('embedded', true);
    fixture.detectChanges();
    await flushTicks();
    episodeReqs()[0].flush({ id: 'n1', title: 'Synthetic headline', contentKind: 'NewsReport', parentName: 'Synthetic Desk', duration: '0:05:00', subjects: [] });
    await flushTicks();
    dialog.open.mockReturnValue({ afterClosed: () => of({ noChange: true }) });

    fixture.componentInstance.editParent({ hub: 'news', name: 'Synthetic Desk' });
    await flushTicks();

    expect(episodeReqs().length).toBe(0);
  });

  it('does not refetch or wipe cards when the parent passes the same ids again (new array)', async () => {
    const fixture = TestBed.createComponent(EpisodesApiComponent);
    fixture.componentRef.setInput('episodeIds', ['e1', 'e2']);
    fixture.componentRef.setInput('embedded', true);
    fixture.detectChanges();
    await flushTicks();
    expect(episodeReqs().length).toBe(2);
    fixture.componentRef.setInput('episodeIds', ['e1', 'e2']);
    fixture.detectChanges();
    await flushTicks();
    expect(episodeReqs().length).toBe(0);
  });

  it('cancels an in-flight load when the ids change, so a stale response cannot win', async () => {
    const fixture = TestBed.createComponent(EpisodesApiComponent);
    fixture.componentRef.setInput('episodeIds', ['old']);
    fixture.componentRef.setInput('embedded', true);
    fixture.detectChanges();
    await flushTicks();
    const [stale] = episodeReqs();
    fixture.componentRef.setInput('episodeIds', ['new']);
    fixture.detectChanges();
    await flushTicks();
    expect(stale.cancelled).toBe(true);
    expect(episodeReqs().map(r => new URL(r.request.url).pathname)).toEqual(['/episode/new']);
  });

  it('cancels the in-flight load on destroy', async () => {
    const fixture = TestBed.createComponent(EpisodesApiComponent);
    fixture.componentRef.setInput('episodeIds', ['e1']);
    fixture.componentRef.setInput('embedded', true);
    fixture.detectChanges();
    await flushTicks();
    const [req] = episodeReqs();
    fixture.destroy();
    expect(req.cancelled).toBe(true);
  });

  it('Refresh on /episodes reloads only the current ids, once per click, without hero refetch or site reset', async () => {
    const fixture = TestBed.createComponent(EpisodesApiComponent);
    fixture.detectChanges();
    await flushTicks();
    episodeReqs();
    for (let click = 0; click < 3; click++) {
      fixture.componentInstance.refresh();
      await flushTicks();
      expect(episodeReqs().map(r => new URL(r.request.url).pathname)).toEqual(['/episode/route-id']);
    }
    expect(getHero).toHaveBeenCalledTimes(1);
    expect(site.setQuery).toHaveBeenCalledTimes(1);
  });

  it('shows the error state and stops the spinner when the token request fails', async () => {
    getToken.mockReturnValue(throwError(() => new Error('login_required')));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const fixture = TestBed.createComponent(EpisodesApiComponent);
    fixture.componentRef.setInput('episodeIds', ['e1']);
    fixture.componentRef.setInput('embedded', true);
    fixture.detectChanges();
    await flushTicks();
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('mat-progress-bar')).toBeNull();
    expect(Array.from(el.querySelectorAll('button')).some(b => b.textContent?.includes('Try again'))).toBe(true);
    expect(episodeReqs().length).toBe(0);
  });

  const filmId = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
  /** Synthetic GET /episode/{id} body for a film row (RPP #1063: contentKind, slug, path; no parent). */
  const filmRow = {
    id: filmId,
    title: 'One Off',
    description: 'A synthetic film',
    posted: false,
    tweeted: false,
    ignored: false,
    removed: false,
    explicit: false,
    release: '1999-01-01T00:00:00Z',
    duration: '01:42:00',
    subjects: [],
    contentKind: ContentKindDto.Film,
    slug: 'One Off',
    path: '/film/One%20Off/fexample'
  };

  it('Index opens the index dialog for the podcast name', () => {
    dialog.open.mockReturnValue({ afterClosed: () => of(undefined) });
    const fixture = TestBed.createComponent(EpisodesApiComponent);
    fixture.componentInstance.index('Synthetic Pod');
    expect(dialog.open).toHaveBeenCalledWith(
      IndexDialogComponent,
      expect.objectContaining({ data: { kind: 'podcast', name: 'Synthetic Pod' } })
    );
  });

  it('Index afterClosed alreadyRunning / timedOut snacks (no silent close)', () => {
    const fixture = TestBed.createComponent(EpisodesApiComponent);

    dialog.open.mockReturnValue({ afterClosed: () => of({ alreadyRunning: true }) });
    fixture.componentInstance.index('Synthetic Pod');
    expect(snackBar.open).toHaveBeenCalledWith(
      'Podcast indexing already running. Try again shortly.',
      'Ok',
      { duration: 10000 }
    );

    snackBar.open.mockClear();
    dialog.open.mockReturnValue({ afterClosed: () => of({ timedOut: true }) });
    fixture.componentInstance.index('Synthetic Pod');
    expect(snackBar.open).toHaveBeenCalledWith(
      'Podcast indexing ran out of time. Anything it saved will appear shortly; try again later.',
      'Ok',
      { duration: 10000 }
    );
  });

  it('a film row gets the curator menu; Edit opens the film dialog (PATCH /film), not the podcast editor, then refreshes the row', async () => {
    dialog.open.mockReturnValue({ afterClosed: () => of({ updated: true, parentName: 'One Off' }) });
    const fixture = TestBed.createComponent(EpisodesApiComponent);
    fixture.componentRef.setInput('episodeIds', [filmId]);
    fixture.componentRef.setInput('embedded', true);
    fixture.detectChanges();
    await flushTicks();
    episodeReqs()[0].flush(filmRow);
    await flushTicks();
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.curator-card__overflow')).not.toBeNull();
    // The API path is already encoded; the row link must not encode it again (%2520).
    expect(el.querySelector('mat-card-title a')?.getAttribute('href')).toBe('/film/One%20Off/fexample');
    fixture.componentInstance.editRow(wireApiEpisode({ ...filmRow, release: new Date(filmRow.release) }));
    expect(dialog.open).toHaveBeenCalledWith(EditFilmDialogComponent, expect.objectContaining({ data: { filmId } }));
    expect(snackBar.open).toHaveBeenCalledWith('Film updated', 'Ok', expect.anything());
    await flushTicks();
    expect(episodeReqs().map(r => new URL(r.request.url).pathname)).toEqual([`/episode/${filmId}`]);
  });

  it('links each reviewed episode to its page by the short id, never the raw guid', async () => {
    const guid = '00112233-4455-4677-8899-aabbccddeeff';
    const fixture = TestBed.createComponent(EpisodesApiComponent);
    fixture.componentRef.setInput('episodeIds', [guid]);
    fixture.componentRef.setInput('embedded', true);
    fixture.detectChanges();
    await flushTicks();
    http.expectOne(r => r.url.endsWith(`/episode/${guid}`)).flush({
      id: guid, title: 'Synthetic Part', podcastName: 'Synthetic Pod', description: '', posted: false, tweeted: false,
      ignored: false, removed: false, explicit: false, release: '2026-01-02T00:00:00Z', duration: '00:10:00', subjects: [],
    });
    await flushTicks();
    fixture.detectChanges();
    await fixture.whenStable();
    const hrefs = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('a[href]')).map(a => a.getAttribute('href') ?? '');
    expect(hrefs).toContain(`/podcast/Synthetic%20Pod/${new GuidService().toBase64(guid)}`);
    expect(hrefs.filter(h => h.includes(guid))).toEqual([]);
  });
  describe('hero promote control appears only for items the homepage will include (RPP #1727)', () => {
    const HOUR = 3600_000;
    const MIN = 60_000;
    const kinds = [
      ['podcast Episode', ContentKindDto.Episode],
      ['TvShowEpisode', ContentKindDto.TvShowEpisode],
      ['Film', ContentKindDto.Film],
      ['NewsReport', ContentKindDto.NewsReport],
    ] as const;
    const rowId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
    const render = async (kind: string, releaseOffsetMs: number) => {
      const fixture = TestBed.createComponent(EpisodesApiComponent);
      fixture.componentRef.setInput('episodeIds', [rowId]);
      fixture.componentRef.setInput('embedded', true);
      fixture.detectChanges();
      await flushTicks();
      episodeReqs()[0].flush({
        id: rowId, title: 'Synthetic', podcastName: 'Synthetic Pod', description: '', posted: false, tweeted: false,
        ignored: false, removed: false, explicit: false, duration: '00:10:00', subjects: [], contentKind: kind,
        release: new Date(Date.now() + releaseOffsetMs).toISOString(),
      });
      await flushTicks();
      fixture.detectChanges();
      return fixture;
    };

    it.each(kinds)('%s released an hour ago shows the promote star and clicking it promotes that id', async (_name, kind) => {
      const toggle = TestBed.inject(HeroCurationService).toggleEpisode as ReturnType<typeof vi.fn>;
      toggle.mockResolvedValue({ episodeIds: [rowId], updatedAt: null });
      const fixture = await render(kind, -HOUR);
      const button = (fixture.nativeElement as HTMLElement).querySelector('app-hero-promote-button button') as HTMLButtonElement | null;
      expect(button).not.toBeNull();
      button!.click();
      await flushTicks();
      expect(toggle).toHaveBeenCalledWith(rowId, [], null);
    });

    it.each(kinds)('%s released one minute in the future has no promote star (the homepage only includes release <= now)', async (_name, kind) => {
      const fixture = await render(kind, MIN);
      expect((fixture.nativeElement as HTMLElement).querySelector('app-hero-promote-button')).toBeNull();
    });

    it.each(kinds)('%s released 23 hours in the future has no promote star', async (_name, kind) => {
      const fixture = await render(kind, 23 * HOUR);
      expect((fixture.nativeElement as HTMLElement).querySelector('app-hero-promote-button')).toBeNull();
    });

    it.each(kinds)('%s released 8 days ago has no promote star (outside the 7 day homepage window)', async (_name, kind) => {
      const fixture = await render(kind, -8 * 24 * HOUR);
      expect((fixture.nativeElement as HTMLElement).querySelector('app-hero-promote-button')).toBeNull();
    });
  });

  describe('bulk news report move, host wiring (website #838)', () => {
    const org = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
    const show = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
    const report = (id: string) => ({
      id, title: `Synthetic ${id}`, contentKind: 'NewsReport', parentName: 'Synthetic Desk', duration: '0:05:00', subjects: [],
      release: '2026-01-02T00:00:00Z',
    });
    const move = { targetNewsShowId: show, targetNewsShowName: 'Morning Show', movedReportIds: ['n1'], alreadyMovedReportIds: [], notFoundReportIds: [], conflictReportIds: [] };
    type Fixture = ReturnType<typeof TestBed.createComponent<EpisodesApiComponent>>;

    async function settle(fixture: Fixture) {
      for (let i = 0; i < 5; i++) {
        await flushTicks();
        fixture.detectChanges();
      }
    }
    const el = (fixture: Fixture) => fixture.nativeElement as HTMLElement;
    const button = (fixture: Fixture, selector: string) => el(fixture).querySelector<HTMLButtonElement>(selector);
    const toolbarButton = (fixture: Fixture, label: string) =>
      Array.from(el(fixture).querySelectorAll('button')).find(b => b.textContent?.trim() === label);
    const checkboxes = (fixture: Fixture) => Array.from(el(fixture).querySelectorAll<HTMLInputElement>('input[type="checkbox"]'));

    /** Loads the ids (those in `failing` answer 500), ticks the first card, opens the panel and leaves the move POST pending. */
    async function startMove(ids: string[], failing: string[] = []) {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const fixture = TestBed.createComponent(EpisodesApiComponent);
      fixture.componentRef.setInput('episodeIds', ids);
      fixture.componentRef.setInput('embedded', true);
      await settle(fixture);
      for (const req of episodeReqs()) {
        const id = req.request.url.split('/').pop()!;
        if (failing.includes(id)) {
          req.flush({}, { status: 500, statusText: 'Server Error' });
        } else {
          req.flush(report(id));
        }
      }
      await settle(fixture);
      checkboxes(fixture)[0].click();
      await settle(fixture);
      button(fixture, '.open-news-reports-move')!.click();
      await settle(fixture);
      http.expectOne(r => r.url.endsWith('/newsreport/n1')).flush({ id: 'n1', newsOrganisationId: org, newsOrganisationName: 'Synthetic Desk' });
      await settle(fixture);
      http.expectOne(r => r.url.endsWith(`/newsorganisation/${org}/shows`)).flush([{ id: show, name: 'Morning Show' }]);
      await settle(fixture);
      const select = el(fixture).querySelector<HTMLSelectElement>('select.news-reports-select')!;
      select.value = show;
      select.dispatchEvent(new Event('change'));
      await settle(fixture);
      button(fixture, '.move-reports-to-news-show')!.click();
      await settle(fixture);
      const post = http.expectOne(r => r.method === 'POST' && r.url.endsWith(`/newsshow/${show}/reports/move`));
      return { fixture, post };
    }

    it('holds the card checkboxes, both bar buttons and Refresh while the move is being sent, then releases them', async () => {
      const { fixture, post } = await startMove(['n1', 'n2']);
      const held = () => [
        ...checkboxes(fixture).map(c => c.disabled),
        button(fixture, '.open-news-reports-move')!.disabled,
        button(fixture, '.clear-news-reports-selection')!.disabled,
        toolbarButton(fixture, 'Refresh')!.disabled,
      ];
      expect(held()).toEqual([true, true, true, true, true]);

      post.flush({ ...move, movedReportIds: [], notFoundReportIds: ['n1'] }, { status: 202, statusText: 'Accepted' });
      await settle(fixture);

      expect(held()).toEqual([false, false, false, false, false]);
    });

    it('holds Try again while the move is being sent', async () => {
      const { fixture, post } = await startMove(['n1', 'n2'], ['n2']);
      expect(toolbarButton(fixture, 'Try again')!.disabled).toBe(true);
      post.flush({ ...move, movedReportIds: [] }, { status: 202, statusText: 'Accepted' });
      await settle(fixture);
      expect(toolbarButton(fixture, 'Try again')!.disabled).toBe(false);
    });

    it('unticks a moved report once its card is re-read', async () => {
      const { fixture, post } = await startMove(['n1']);
      post.flush(move, { status: 202, statusText: 'Accepted' });
      await settle(fixture);
      episodeReqs()[0].flush(report('n1'));
      await settle(fixture);
      expect(checkboxes(fixture)[0].checked).toBe(false);
      expect(snackBar.open).not.toHaveBeenCalled();
    });

    it('keeps a moved report ticked and says so when its card cannot be re-read', async () => {
      const { fixture, post } = await startMove(['n1']);
      post.flush(move, { status: 202, statusText: 'Accepted' });
      await settle(fixture);
      episodeReqs()[0].flush({}, { status: 500, statusText: 'Server Error' });
      await settle(fixture);
      expect(checkboxes(fixture)[0].checked).toBe(true);
      expect(snackBar.open).toHaveBeenCalledWith('The move was saved, but some cards could not be re-read. Press Refresh.', 'Ok', { duration: 10000 });
    });
  });

  describe('after an edit-podcast save', () => {
    const podId = '11111111-1111-4111-8111-111111111111';
    const otherPodId = '22222222-2222-4222-8222-222222222222';
    const inherits = '33333333-3333-4333-8333-333333333333';
    const ownLanguage = '44444444-4444-4444-8444-444444444444';
    const otherPodcast = '55555555-5555-4555-8555-555555555555';
    const body = (id: string, podcastId: string, lang?: string) => ({
      id, title: `Synthetic ${id.slice(0, 4)}`, podcastId, podcastName: podcastId === podId ? 'Synthetic Pod' : 'Other Pod',
      description: '', posted: false, tweeted: false, ignored: false, removed: false, explicit: false,
      release: '2026-01-02T00:00:00Z', duration: '00:09:18', subjects: [], lang,
    });
    const cardOrder = [inherits, ownLanguage, otherPodcast];
    /** Cards render in id order (forkJoin keeps it); each card's flag after the duration, or null. */
    const flagOf = (el: HTMLElement, id: string) =>
      el.querySelectorAll('mat-card.curator-card')[cardOrder.indexOf(id)]
        ?.querySelector('.curator-card__lang')?.textContent?.trim() ?? null;

    async function loadCards() {
      const fixture = TestBed.createComponent(EpisodesApiComponent);
      fixture.componentRef.setInput('episodeIds', cardOrder);
      fixture.componentRef.setInput('embedded', true);
      fixture.detectChanges();
      await flushTicks();
      const reqs = episodeReqs();
      reqs.find(r => r.request.url.endsWith(inherits))!.flush(body(inherits, podId));
      reqs.find(r => r.request.url.endsWith(ownLanguage))!.flush(body(ownLanguage, podId, 'es'));
      reqs.find(r => r.request.url.endsWith(otherPodcast))!.flush(body(otherPodcast, otherPodId));
      await flushTicks();
      fixture.detectChanges();
      return fixture;
    }

    it('re-reads only that podcast\'s cards, so an inherited default language shows its flag without Refresh', async () => {
      dialog.open.mockReturnValue({ afterClosed: () => of({ updated: true, response: {} }) });
      const fixture = await loadCards();
      const el = fixture.nativeElement as HTMLElement;
      expect(flagOf(el, inherits)).toBeNull();
      expect(flagOf(el, ownLanguage)).toBe('🇪🇸');

      fixture.componentInstance.editPodcast({ podcastName: 'Synthetic Pod', podcastId: podId, episodeId: inherits });
      await flushTicks();
      const refetch = episodeReqs();
      expect(refetch.map(r => new URL(r.request.url).pathname).sort()).toEqual([`/episode/${inherits}`, `/episode/${ownLanguage}`].sort());
      // Server-side propagation moved the inheriting episode to Hindi; the episode with its own language kept it.
      refetch.find(r => r.request.url.endsWith(inherits))!.flush(body(inherits, podId, 'hi'));
      refetch.find(r => r.request.url.endsWith(ownLanguage))!.flush(body(ownLanguage, podId, 'es'));
      await flushTicks();
      fixture.detectChanges();

      expect(flagOf(el, inherits)).toBe('🇮🇳');
      expect(flagOf(el, ownLanguage)).toBe('🇪🇸');
      expect(flagOf(el, otherPodcast)).toBeNull();
      expect(snackBar.open).toHaveBeenCalledWith('Podcast updated', 'Ok', expect.anything());
    });

    it('a failed re-read keeps that card and still updates the others', async () => {
      dialog.open.mockReturnValue({ afterClosed: () => of({ updated: true, response: {} }) });
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const fixture = await loadCards();
      const el = fixture.nativeElement as HTMLElement;
      fixture.componentInstance.editPodcast({ podcastName: 'Synthetic Pod', podcastId: podId });
      await flushTicks();
      const refetch = episodeReqs();
      refetch.find(r => r.request.url.endsWith(inherits))!.flush(body(inherits, podId, 'hi'));
      refetch.find(r => r.request.url.endsWith(ownLanguage))!.flush('boom', { status: 500, statusText: 'Server Error' });
      await flushTicks();
      fixture.detectChanges();
      expect(flagOf(el, inherits)).toBe('🇮🇳');
      expect(flagOf(el, ownLanguage)).toBe('🇪🇸');
      expect(el.querySelectorAll('mat-card.curator-card').length).toBe(3);
    });

    it('does not re-read anything when the dialog reports no change', async () => {
      dialog.open.mockReturnValue({ afterClosed: () => of({ noChange: true }) });
      const fixture = await loadCards();
      fixture.componentInstance.editPodcast({ podcastName: 'Synthetic Pod', podcastId: podId });
      await flushTicks();
      expect(episodeReqs().length).toBe(0);
    });

    it('a re-read landing while a suggested guest is being added does not overwrite that card', async () => {
      dialog.open.mockReturnValue({ afterClosed: () => of({ updated: true, response: {} }) });
      const fixture = TestBed.createComponent(EpisodesApiComponent);
      fixture.componentRef.setInput('episodeIds', [inherits]);
      fixture.componentRef.setInput('embedded', true);
      fixture.detectChanges();
      await flushTicks();
      const guest = { person: { id: 'synthetic-guest', name: 'Synthetic Guest' }, matchResults: [] };
      episodeReqs()[0].flush({ ...body(inherits, podId), guestSuggestions: [guest] });
      await flushTicks();
      fixture.detectChanges();
      const component = fixture.componentInstance;
      const card = () => (component as unknown as { episodes: () => { lang?: string; guestPeople?: { name: string }[] }[] }).episodes()[0];

      component.addSuggestedGuest(card() as never, 'Synthetic Guest');
      await flushTicks();
      const patch = http.expectOne(r => r.method === 'PATCH');
      component.editPodcast({ podcastName: 'Synthetic Pod', podcastId: podId });
      await flushTicks();
      // The podcast re-read lands first, without the guest: the card keeps the in-flight guest.
      http.expectOne(r => r.method === 'GET' && r.url.endsWith(`/episode/${inherits}`)).flush(body(inherits, podId, 'hi'));
      await flushTicks();
      expect(card().guestPeople?.map(x => x.name)).toEqual(['Synthetic Guest']);

      // The guest save's own GET then binds the server state (guest + inherited language).
      patch.flush(null);
      await flushTicks();
      http.expectOne(r => r.method === 'GET' && r.url.endsWith(`/episode/${inherits}`))
        .flush({ ...body(inherits, podId, 'hi'), guestPeople: [guest.person] });
      await flushTicks();
      fixture.detectChanges();
      expect(card().guestPeople?.map(x => x.name)).toEqual(['Synthetic Guest']);
      expect(card().lang).toBe('hi');
    });
  });
});

describe('EpisodesApiComponent un-tweet fallback (RPP#1936)', () => {
  let http: HttpTestingController;
  let dialog: { open: ReturnType<typeof vi.fn> };
  let snackBar: { open: ReturnType<typeof vi.fn> };

  beforeEach(async () => {
    dialog = { open: vi.fn() };
    snackBar = { open: vi.fn() };
    await TestBed.configureTestingModule({
      imports: [EpisodesApiComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: ActivatedRoute, useValue: { params: new BehaviorSubject<Record<string, string>>({ episodeIds: JSON.stringify(['t1']) }) } },
        { provide: AuthServiceWrapper, useValue: { roles: of(['Curator']), authService: { getAccessTokenSilently: vi.fn(() => of('tok')) } } },
        { provide: SiteService, useValue: { setQuery: vi.fn(), setPodcast: vi.fn(), setSubject: vi.fn() } },
        { provide: HeroCurationService, useValue: { getHeroCuration: vi.fn(() => Promise.resolve({ episodeIds: [], updatedAt: null })), toggleEpisode: vi.fn() } },
        { provide: MatDialog, useValue: dialog },
        { provide: MatSnackBar, useValue: snackBar },
      ],
    }).compileComponents();
    http = TestBed.inject(HttpTestingController);
  });

  const tick = () => new Promise(r => setTimeout(r, 0));
  const card = (tweeted: boolean) => ({
    id: 't1', title: 'Synthetic', podcastId: 'p1', podcastName: 'Pod', tweeted, duration: '0:30:00', subjects: []
  });

  async function load() {
    const fixture = TestBed.createComponent(EpisodesApiComponent);
    fixture.detectChanges();
    await tick();
    http.expectOne(r => new URL(r.url).pathname === '/episode/t1').flush(card(true));
    await tick();
    return fixture.componentInstance;
  }

  async function untweet(component: EpisodesApiComponent, patchBody: object | null, getBody: object) {
    component.toggleTweeted(rows(component)[0]);
    await tick();
    const patch = http.expectOne(r => r.method === 'PATCH');
    expect(patch.request.body).toEqual({ tweeted: false });
    patch.flush(patchBody, { status: 202, statusText: 'Accepted' });
    await tick();
    http.expectOne(r => r.method === 'GET' && new URL(r.url).pathname === '/episode/t1').flush(getBody);
    await tick();
    await tick();
  }

  it('opens the Delete manually dialog with the failure and stored post id when X blocks the delete', async () => {
    const component = await load();
    dialog.open.mockReturnValue({ afterClosed: () => of({ closed: true }) });
    await untweet(component,
      { tweetDeleted: false, tweetDeleteFailure: 'TooManyRequests', tweetPostId: '1850000000000000001', blueskyPostDeleted: null, searchIndexerState: null },
      card(true));

    expect(dialog.open).toHaveBeenCalledTimes(1);
    expect(dialog.open.mock.calls[0][1].data).toEqual({
      episodeId: 't1', tweetDeleteFailure: 'TooManyRequests', tweetPostId: '1850000000000000001'
    });
    // Closed without marking: the GET body (still tweeted) is what the card shows, not the optimistic flag.
    expect(rows(component)[0].tweeted).toBe(true);
  });

  it('binds the re-read episode returned by the dialog after Mark as un-tweeted', async () => {
    const component = await load();
    dialog.open.mockReturnValue({ afterClosed: () => of({ markedUnTweeted: true, episode: card(false) }) });
    await untweet(component,
      { tweetDeleted: false, tweetDeleteFailure: 'Failed', blueskyPostDeleted: null, searchIndexerState: null },
      card(true));

    expect(dialog.open.mock.calls[0][1].data).toEqual({ episodeId: 't1', tweetDeleteFailure: 'Failed', tweetPostId: null });
    expect(rows(component)[0].tweeted).toBe(false);
  });

  it('reports a failure to open the dialog instead of leaving an unhandled rejection, and restores the tweeted flag', async () => {
    const component = await load();
    dialog.open.mockImplementation(() => { throw new Error('dialog failed'); });
    await untweet(component,
      { tweetDeleted: false, tweetDeleteFailure: 'Failed', blueskyPostDeleted: null, searchIndexerState: null },
      card(true));
    expect(snackBar.open).toHaveBeenCalledWith('Failed to update episode', 'Ok', { duration: 5000 });
    expect(rows(component)[0].tweeted).toBe(true);
  });

  it('does not open the dialog when the delete succeeded', async () => {
    const component = await load();
    await untweet(component, { tweetDeleted: true, blueskyPostDeleted: null, searchIndexerState: null }, card(false));
    expect(dialog.open).not.toHaveBeenCalled();
    expect(rows(component)[0].tweeted).toBe(false);
  });
});

/** The list signal is protected; read it through a typed view in these specs. */
function rows(component: unknown): ApiEpisode[] {
  return (component as { episodes: () => ApiEpisode[] }).episodes();
}

describe('EpisodesApiComponent multi-select news report move (RPP #1945)', () => {
  let http: HttpTestingController;
  const orgA = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
  const showA = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [EpisodesApiComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: ActivatedRoute, useValue: { params: new BehaviorSubject<Record<string, string>>({ episodeIds: JSON.stringify(['n1', 'n2', 'p1']) }) } },
        { provide: AuthServiceWrapper, useValue: { roles: of(['Curator']), authService: { getAccessTokenSilently: vi.fn(() => of('tok')) } } },
        { provide: SiteService, useValue: { setQuery: vi.fn(), setPodcast: vi.fn(), setSubject: vi.fn() } },
        { provide: HeroCurationService, useValue: { getHeroCuration: vi.fn(() => Promise.resolve({ episodeIds: [], updatedAt: null })), toggleEpisode: vi.fn() } },
        { provide: MatDialog, useValue: { open: vi.fn() } },
        { provide: MatSnackBar, useValue: { open: vi.fn() } },
      ],
    }).compileComponents();
    http = TestBed.inject(HttpTestingController);
  });

  const tick = () => new Promise(r => setTimeout(r, 0));
  const path = (r: { url: string }) => new URL(r.url).pathname;
  const report = (id: string, title: string) => ({
    id, title, contentKind: 'NewsReport', parentName: 'The Desk', podcastName: 'The Desk', duration: '0:05:00', subjects: [], release: '2026-01-01T00:00:00Z'
  });

  async function load() {
    const fixture = TestBed.createComponent(EpisodesApiComponent);
    fixture.detectChanges();
    await tick();
    http.expectOne(r => path(r) === '/episode/n1').flush(report('n1', 'First report'));
    http.expectOne(r => path(r) === '/episode/n2').flush(report('n2', 'Second report'));
    http.expectOne(r => path(r) === '/episode/p1').flush({ id: 'p1', title: 'A podcast episode', podcastName: 'Pod', podcastId: 'p', duration: '0:30:00', subjects: [], release: '2026-01-01T00:00:00Z' });
    await tick();
    fixture.detectChanges();
    return fixture;
  }

  const el = (f: { nativeElement: unknown }) => f.nativeElement as HTMLElement;
  const boxes = (f: { nativeElement: unknown }) => Array.from(el(f).querySelectorAll<HTMLInputElement>('input.news-report-select'));

  async function tickAll(f: { detectChanges: () => void }) {
    for (let i = 0; i < 6; i++) {
      await tick();
      f.detectChanges();
    }
  }

  it('offers a select checkbox on news reports only, labelled with the report title', async () => {
    const fixture = await load();
    const found = boxes(fixture);
    expect(found.length).toBe(2);
    expect(found[0].getAttribute('aria-label') ?? found[0].labels?.[0]?.textContent).toContain('First report');
    expect(el(fixture).querySelector('.news-reports-selection')).toBeNull();
  });

  it('shows the selection count, Move to show and Clear selection once reports are ticked', async () => {
    const fixture = await load();
    boxes(fixture)[0].click();
    boxes(fixture)[1].click();
    fixture.detectChanges();
    const bar = el(fixture).querySelector('.news-reports-selection')!;
    expect(bar.textContent).toContain('2 news reports selected');
    expect(bar.querySelector('button.open-news-reports-move')).not.toBeNull();
    (bar.querySelector('button.clear-news-reports-selection') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(el(fixture).querySelector('.news-reports-selection')).toBeNull();
    expect(boxes(fixture).every(b => !b.checked)).toBe(true);
  });

  it('moves the selected reports then re-GETs each moved report and clears them from the selection (CQRS)', async () => {
    const fixture = await load();
    boxes(fixture)[0].click();
    boxes(fixture)[1].click();
    fixture.detectChanges();
    (el(fixture).querySelector('button.open-news-reports-move') as HTMLButtonElement).click();
    fixture.detectChanges();
    http.expectOne(r => path(r) === '/newsreport/n1').flush({ id: 'n1', newsOrganisationId: orgA, newsOrganisationName: 'The Desk' });
    http.expectOne(r => path(r) === '/newsreport/n2').flush({ id: 'n2', newsOrganisationId: orgA, newsOrganisationName: 'The Desk' });
    await tickAll(fixture);
    http.expectOne(r => path(r) === `/newsorganisation/${orgA}/shows`).flush([{ id: showA, name: 'Morning Show' }]);
    await tickAll(fixture);
    const select = el(fixture).querySelector<HTMLSelectElement>('select.news-reports-select')!;
    select.value = showA;
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    (el(fixture).querySelector('button.move-reports-to-news-show') as HTMLButtonElement).click();
    await tickAll(fixture);
    const post = http.expectOne(r => r.method === 'POST' && path(r) === `/newsshow/${showA}/reports/move`);
    expect(post.request.body).toEqual({ reportIds: ['n1', 'n2'] });
    http.expectNone(r => r.method === 'GET' && path(r).startsWith('/episode/'));
    post.flush({ targetNewsShowId: showA, targetNewsShowName: 'Morning Show', movedReportIds: ['n1', 'n2'], alreadyMovedReportIds: [], notFoundReportIds: [], conflictReportIds: [] },
      { status: 202, statusText: 'Accepted' });
    await tickAll(fixture);
    // The 202 is an outcome only: each moved report is re-read and that body is bound.
    http.expectOne(r => r.method === 'GET' && path(r) === '/episode/n1').flush(report('n1', 'First report'));
    http.expectOne(r => r.method === 'GET' && path(r) === '/episode/n2').flush(report('n2', 'Second report'));
    await tickAll(fixture);
    expect(boxes(fixture).every(b => !b.checked)).toBe(true);
    expect(el(fixture).querySelector('.news-reports-selection')).toBeNull();
  });

  it('holds the selection, its buttons and Refresh while the move is being sent (website #838)', async () => {
    const fixture = await load();
    boxes(fixture)[0].click();
    fixture.detectChanges();
    const component = fixture.componentInstance as unknown as { isMovingReports: { set: (v: boolean) => void } };
    component.isMovingReports.set(true);
    fixture.detectChanges();

    const bar = el(fixture).querySelector('.news-reports-selection')!;
    expect(Array.from(bar.querySelectorAll('button')).slice(0, 2).map(b => b.disabled)).toEqual([true, true]);
    expect(boxes(fixture).map(b => b.disabled)).toEqual([true, true]);
  });

  it('keeps a conflicting report selected and re-GETs only the reports the command moved', async () => {
    const fixture = await load();
    const component = fixture.componentInstance as unknown as {
      onReportsMoved: (o: { movedReportIds: string[]; alreadyMovedReportIds: string[]; notFoundReportIds: string[]; conflictReportIds: string[] }) => Promise<void>
    };
    boxes(fixture)[0].click();
    boxes(fixture)[1].click();
    fixture.detectChanges();
    const done = component.onReportsMoved({ movedReportIds: ['n1'], alreadyMovedReportIds: [], notFoundReportIds: [], conflictReportIds: ['n2'] });
    await tick();
    http.expectOne(r => r.method === 'GET' && path(r) === '/episode/n1').flush(report('n1', 'First report'));
    await done;
    fixture.detectChanges();
    expect(boxes(fixture).map(b => b.checked)).toEqual([false, true]);
    http.expectNone(r => path(r) === '/episode/n2');
  });
});
