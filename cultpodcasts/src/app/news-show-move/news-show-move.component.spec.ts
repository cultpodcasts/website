import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import type { NewsReportNewsShowMoveResponse, NewsShowDto } from '@cultpodcasts/contracts';
import { of } from 'rxjs';
import { environment } from '../../environments/environment';
import { authInterceptor } from '../auth.interceptor';
import { AuthServiceWrapper } from '../auth-service-wrapper.class';
import { NewsShowMoveComponent } from './news-show-move.component';

const reportId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const organisationId = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const showA = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const showB = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
const api = (path: string) => new URL(path, environment.api).toString();

// The list returns full NewsShowDto rows; the control reads only id and name.
const shows = [
  { id: showA, name: 'Morning Show' },
  { id: showB, name: 'Evening Show' }
] as NewsShowDto[];

const outcome = (over: Partial<NewsReportNewsShowMoveResponse> = {}): NewsReportNewsShowMoveResponse => ({
  targetNewsShowId: showA,
  targetNewsShowName: 'Morning Show',
  movedReportIds: [reportId],
  alreadyMovedReportIds: [],
  notFoundReportIds: [],
  conflictReportIds: [],
  ...over
});

describe('NewsShowMoveComponent', () => {
  let fixture: ComponentFixture<NewsShowMoveComponent>;
  let changed: ReturnType<typeof vi.fn<(o: NewsReportNewsShowMoveResponse) => void>>;

  beforeEach(async () => {
    changed = vi.fn<(o: NewsReportNewsShowMoveResponse) => void>();
    await TestBed.configureTestingModule({
      imports: [NewsShowMoveComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        { provide: AuthServiceWrapper, useValue: { authService: { getAccessTokenSilently: () => of('test-token') } } }
      ]
    }).compileComponents();
  });

  afterEach(() => TestBed.inject(HttpTestingController).verify());

  const root = () => fixture.nativeElement as HTMLElement;
  const text = (selector: string) => (root().querySelector(selector)?.textContent ?? '').trim();

  async function settle() {
    for (let i = 0; i < 10; i++) {
      await Promise.resolve();
      fixture.detectChanges();
      await fixture.whenStable();
    }
  }

  async function expectSoon(url: string, method: string): Promise<TestRequest> {
    const http = TestBed.inject(HttpTestingController);
    for (let i = 0; i < 30; i++) {
      const hits = http.match((r) => r.urlWithParams === url && r.method === method);
      if (hits.length === 1) {
        return hits[0];
      }
      await Promise.resolve();
    }
    return http.expectOne((r) => r.urlWithParams === url && r.method === method);
  }

  async function open(shownShows: NewsShowDto[] | 'error' = shows, disabled = false, current: { id?: string | null; name?: string | null } = { id: showA, name: 'Morning Show' }) {
    fixture = TestBed.createComponent(NewsShowMoveComponent);
    fixture.componentRef.setInput('reportId', reportId);
    fixture.componentRef.setInput('newsOrganisationId', organisationId);
    fixture.componentRef.setInput('newsOrganisationName', 'The Desk');
    fixture.componentRef.setInput('disabled', disabled);
    fixture.componentRef.setInput('currentShowId', current.id);
    fixture.componentRef.setInput('currentShowName', current.name);
    fixture.componentInstance.changed.subscribe((o) => changed(o));
    fixture.detectChanges();
    const list = await expectSoon(api(`/newsorganisation/${organisationId}/shows`), 'GET');
    if (shownShows === 'error') {
      list.flush({ error: 'boom' }, { status: 500, statusText: 'Server Error' });
    } else {
      list.flush(shownShows);
    }
    await settle();
    return fixture.componentInstance;
  }

  const select = () => root().querySelector<HTMLSelectElement>('select.news-show-select')!;
  const moveButton = () => root().querySelector<HTMLButtonElement>('button.move-to-news-show')!;
  const returnButton = () => root().querySelector<HTMLButtonElement>('button.return-to-desk')!;
  const retryButton = () => root().querySelector<HTMLButtonElement>('button.retry-news-show-move');

  function choose(id: string) {
    const el = select();
    el.value = id;
    el.dispatchEvent(new Event('change'));
    fixture.detectChanges();
  }

  it('names the organisation, lists its shows from GET newsorganisation/{id}/shows and explains that the row is kept', async () => {
    await open();
    expect(text('.news-show-organisation')).toContain('The Desk');
    expect(Array.from(select().options).map((o) => o.textContent?.trim())).toEqual(['Choose a show', 'Morning Show', 'Evening Show']);
    const help = text('.news-show-help');
    expect(help).toContain('same report');
    expect(help).toContain('post');
    expect(help).toContain('hero');
    expect(select().getAttribute('aria-describedby')).toContain(root().querySelector('.news-show-help')!.id);
  });

  it('shows the current news show by name when the report is on a show', async () => {
    await open(shows, false, { id: showA, name: 'Morning Show' });
    expect(text('.news-show-current')).toBe('Current show: Morning Show');
  });

  it('shows the desk state when the report has no news show', async () => {
    await open(shows, false, { id: undefined, name: undefined });
    expect(text('.news-show-current')).toBe('Current show: None (on the desk)');
    await open(shows, false, { id: null, name: null });
    expect(text('.news-show-current')).toBe('Current show: None (on the desk)');
  });

  it('disables Return to desk for a desk report and enables it for a report on a show', async () => {
    await open(shows, false, { id: null, name: null });
    expect(returnButton().disabled).toBe(true);
    expect(returnButton().getAttribute('aria-describedby')).toBeTruthy();
    fixture.destroy();
    await open(shows, false, { id: showA, name: 'Morning Show' });
    expect(returnButton().disabled).toBe(false);
  });

  it('updates the shown show only when the host binds the re-fetched report, not from the 202 outcome', async () => {
    await open(shows, false, { id: null, name: null });
    choose(showB);
    moveButton().click();
    (await expectSoon(api(`/newsshow/${showB}/reports/move`), 'POST')).flush(
      outcome({ targetNewsShowId: showB, targetNewsShowName: 'Evening Show' }), { status: 202, statusText: 'Accepted' });
    await settle();
    expect(text('.news-show-current')).toContain('desk');
    fixture.componentRef.setInput('currentShowId', showB);
    fixture.componentRef.setInput('currentShowName', 'Evening Show');
    fixture.detectChanges();
    expect(text('.news-show-current')).toBe('Current show: Evening Show');
    expect(returnButton().disabled).toBe(false);
  });

  it('keeps Move disabled until a show is chosen, then POSTs newsshow/{id}/reports/move with this report id only', async () => {
    await open();
    expect(moveButton().disabled).toBe(true);
    choose(showA);
    expect(moveButton().disabled).toBe(false);
    moveButton().click();
    const req = await expectSoon(api(`/newsshow/${showA}/reports/move`), 'POST');
    expect(req.request.body).toEqual({ reportIds: [reportId] });
    req.flush(outcome(), { status: 202, statusText: 'Accepted' });
    await settle();
    expect(text('.news-show-status')).toContain('Moved to Morning Show');
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it('does not bind the outcome as the report: it only announces it and leaves the re-fetch to the host', async () => {
    await open();
    choose(showA);
    moveButton().click();
    (await expectSoon(api(`/newsshow/${showA}/reports/move`), 'POST')).flush(outcome(), { status: 202, statusText: 'Accepted' });
    await settle();
    expect(changed).toHaveBeenCalledWith(expect.objectContaining({ movedReportIds: [reportId] }));
    TestBed.inject(HttpTestingController).expectNone((r) => r.method === 'GET' && r.url.includes('/newsreport/'));
  });

  it('shows saving, disables both actions while sending and ignores a second click', async () => {
    await open();
    choose(showA);
    moveButton().click();
    fixture.detectChanges();
    expect(moveButton().disabled).toBe(true);
    expect(returnButton().disabled).toBe(true);
    expect(root().querySelector('mat-spinner')).not.toBeNull();
    expect(root().querySelector('.news-show-card')!.getAttribute('aria-busy')).toBe('true');
    moveButton().click();
    returnButton().click();
    const req = await expectSoon(api(`/newsshow/${showA}/reports/move`), 'POST');
    req.flush(outcome(), { status: 202, statusText: 'Accepted' });
    await settle();
    expect(root().querySelector('mat-spinner')).toBeNull();
  });

  it('says plainly when the report was already on that show', async () => {
    await open();
    choose(showA);
    moveButton().click();
    (await expectSoon(api(`/newsshow/${showA}/reports/move`), 'POST'))
      .flush(outcome({ movedReportIds: [], alreadyMovedReportIds: [reportId] }), { status: 202, statusText: 'Accepted' });
    await settle();
    expect(text('.news-show-status')).toContain('already on Morning Show');
  });

  it('Return to desk POSTs newsshow/reports/clear and announces it', async () => {
    await open();
    returnButton().click();
    const req = await expectSoon(api('/newsshow/reports/clear'), 'POST');
    expect(req.request.body).toEqual({ reportIds: [reportId] });
    req.flush(outcome({ targetNewsShowId: null, targetNewsShowName: null }), { status: 202, statusText: 'Accepted' });
    await settle();
    expect(text('.news-show-status')).toContain('Returned to the desk');
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it('explains a 409 duplicate video in the target show and writes nothing further', async () => {
    await open();
    choose(showB);
    moveButton().click();
    (await expectSoon(api(`/newsshow/${showB}/reports/move`), 'POST'))
      .flush(outcome({ targetNewsShowId: showB, targetNewsShowName: 'Evening Show', movedReportIds: [], conflictReportIds: [reportId] }),
        { status: 409, statusText: 'Conflict' });
    await settle();
    const error = text('.news-show-error');
    expect(error).toContain('Evening Show');
    expect(error).toContain('cannot move to Evening Show');
    expect(retryButton()).toBeNull();
    expect(changed).not.toHaveBeenCalled();
    expect(moveButton().disabled).toBe(false);
  });

  it('offers Retry for a retryable 409 lease and re-sends the same move', async () => {
    await open();
    choose(showA);
    moveButton().click();
    (await expectSoon(api(`/newsshow/${showA}/reports/move`), 'POST'))
      .flush(outcome({ movedReportIds: [], error: 'Another move is running', retryable: true }), { status: 409, statusText: 'Conflict' });
    await settle();
    expect(text('.news-show-error')).toContain('Another move is running');
    expect(retryButton()).not.toBeNull();
    retryButton()!.click();
    const again = await expectSoon(api(`/newsshow/${showA}/reports/move`), 'POST');
    again.flush(outcome(), { status: 202, statusText: 'Accepted' });
    await settle();
    expect(root().querySelector('.news-show-error')).toBeNull();
    expect(text('.news-show-status')).toContain('Moved to Morning Show');
  });

  it('retries a Return to desk with the clear route', async () => {
    await open();
    returnButton().click();
    (await expectSoon(api('/newsshow/reports/clear'), 'POST'))
      .flush(outcome({ movedReportIds: [], error: 'Busy', retryable: true }), { status: 409, statusText: 'Conflict' });
    await settle();
    retryButton()!.click();
    (await expectSoon(api('/newsshow/reports/clear'), 'POST')).flush(outcome({ targetNewsShowId: null, targetNewsShowName: null }),
      { status: 202, statusText: 'Accepted' });
    await settle();
    expect(text('.news-show-status')).toContain('Returned to the desk');
  });

  it('says the report was not found on a 404', async () => {
    await open();
    choose(showA);
    moveButton().click();
    (await expectSoon(api(`/newsshow/${showA}/reports/move`), 'POST'))
      .flush(outcome({ movedReportIds: [], notFoundReportIds: [reportId] }), { status: 404, statusText: 'Not Found' });
    await settle();
    expect(text('.news-show-error')).toContain('not found');
    expect(changed).not.toHaveBeenCalled();
  });

  it('shows the API message on a 400', async () => {
    await open();
    choose(showA);
    moveButton().click();
    (await expectSoon(api(`/newsshow/${showA}/reports/move`), 'POST'))
      .flush({ message: 'Report ids are required' }, { status: 400, statusText: 'Bad Request' });
    await settle();
    expect(text('.news-show-error')).toContain('Report ids are required');
  });

  it('on a 500 says the move did not finish and offers Retry to resume by re-sending', async () => {
    await open();
    choose(showA);
    moveButton().click();
    (await expectSoon(api(`/newsshow/${showA}/reports/move`), 'POST'))
      .flush(outcome({ movedReportIds: [], error: 'Move did not finish' }), { status: 500, statusText: 'Server Error' });
    await settle();
    expect(text('.news-show-error')).toContain('did not finish');
    expect(retryButton()).not.toBeNull();
  });

  it('keeps Return to desk available and says so when the shows cannot be listed', async () => {
    await open('error');
    expect(text('.news-show-error')).toContain('Could not load');
    expect(select().disabled).toBe(true);
    expect(returnButton().disabled).toBe(false);
  });

  it('says the organisation has no shows and disables the select when the list is empty', async () => {
    await open([]);
    expect(text('.news-show-empty')).toContain('no news shows');
    expect(moveButton().disabled).toBe(true);
  });

  it('disables everything while the host is saving', async () => {
    await open(shows, true);
    choose(showA);
    expect(moveButton().disabled).toBe(true);
    expect(returnButton().disabled).toBe(true);
  });

  it('links the status and error regions for assistive tech and moves focus to the outcome', async () => {
    await open();
    choose(showA);
    moveButton().click();
    (await expectSoon(api(`/newsshow/${showA}/reports/move`), 'POST'))
      .flush(outcome({ movedReportIds: [], conflictReportIds: [reportId] }), { status: 409, statusText: 'Conflict' });
    await settle();
    const error = root().querySelector<HTMLElement>('.news-show-error')!;
    expect(error.getAttribute('role')).toBe('alert');
    expect(error.id).toBeTruthy();
    expect(moveButton().getAttribute('aria-describedby')).toContain(error.id);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(document.activeElement).toBe(root().querySelector('.news-show-outcome'));
  });

  it('does not offer a removed show as a target (website #838)', async () => {
    await open([...shows, { id: organisationId, name: 'Gone Show', removed: true } as NewsShowDto]);

    expect(text('.news-show-select')).not.toContain('Gone Show');
    expect(text('.news-show-select')).toContain('Evening Show');
  });
});
