import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import type { NewsReportNewsShowMoveResponse, NewsShowDto } from '@cultpodcasts/contracts';
import { of } from 'rxjs';
import { environment } from '../../environments/environment';
import { authInterceptor } from '../auth.interceptor';
import { AuthServiceWrapper } from '../auth-service-wrapper.class';
import { NewsReportsMoveComponent, SelectedNewsReport } from './news-reports-move.component';

const r1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const r2 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2';
const r3 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3';
const orgA = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const orgB = 'dddddddd-dddd-4ddd-8ddd-ddddddddddd2';
const showA = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const showB = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
const api = (path: string) => new URL(path, environment.api).toString();
const shows = [{ id: showA, name: 'Morning Show' }, { id: showB, name: 'Evening Show' }] as NewsShowDto[];
const reports: SelectedNewsReport[] = [{ id: r1, title: 'Report One' }, { id: r2, title: 'Report Two' }];

const outcome = (over: Partial<NewsReportNewsShowMoveResponse> = {}): NewsReportNewsShowMoveResponse => ({
  targetNewsShowId: showA,
  targetNewsShowName: 'Morning Show',
  movedReportIds: [r1, r2],
  alreadyMovedReportIds: [],
  notFoundReportIds: [],
  conflictReportIds: [],
  ...over
});
const accepted = { status: 202, statusText: 'Accepted' };

describe('NewsReportsMoveComponent', () => {
  let fixture: ComponentFixture<NewsReportsMoveComponent>;
  let changed: ReturnType<typeof vi.fn<(o: NewsReportNewsShowMoveResponse) => void>>;
  let refetch: ReturnType<typeof vi.fn<(ids: string[]) => void>>;

  beforeEach(async () => {
    changed = vi.fn<(o: NewsReportNewsShowMoveResponse) => void>();
    refetch = vi.fn<(ids: string[]) => void>();
    await TestBed.configureTestingModule({
      imports: [NewsReportsMoveComponent],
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

  /** orgs: the organisation id each selected report belongs to (GET newsreport/{id}); 'error' fails that read. */
  async function open(orgOf: Record<string, string | 'error'> = { [r1]: orgA, [r2]: orgA }, list: NewsShowDto[] | 'error' = shows,
    selected: SelectedNewsReport[] = reports, disabled = false) {
    fixture = TestBed.createComponent(NewsReportsMoveComponent);
    fixture.componentRef.setInput('reports', selected);
    fixture.componentRef.setInput('disabled', disabled);
    fixture.componentInstance.changed.subscribe((o) => changed(o));
    fixture.componentInstance.refetch.subscribe((ids) => refetch(ids));
    fixture.detectChanges();
    for (const r of selected) {
      const req = await expectSoon(api(`/newsreport/${r.id}`), 'GET');
      const org = orgOf[r.id];
      if (org === 'error') {
        req.flush({ error: 'boom' }, { status: 500, statusText: 'Server Error' });
      } else {
        req.flush({ id: r.id, newsOrganisationId: org, newsOrganisationName: org === orgA ? 'The Desk' : 'Other Desk' });
      }
    }
    await settle();
    const orgs = new Set(selected.map((r) => orgOf[r.id]).filter((o) => o && o !== 'error'));
    if (orgs.size === 1 && selected.every((r) => orgOf[r.id] !== 'error')) {
      const req = await expectSoon(api(`/newsorganisation/${[...orgs][0]}/shows`), 'GET');
      if (list === 'error') {
        req.flush({ error: 'boom' }, { status: 500, statusText: 'Server Error' });
      } else {
        req.flush(list);
      }
      await settle();
    }
  }

  const select = () => root().querySelector<HTMLSelectElement>('select.news-reports-select')!;
  const moveButton = () => root().querySelector<HTMLButtonElement>('button.move-reports-to-news-show')!;
  const returnButton = () => root().querySelector<HTMLButtonElement>('button.return-reports-to-desk')!;
  const retryButton = () => root().querySelector<HTMLButtonElement>('button.retry-reports-move');
  const lines = () => Array.from(root().querySelectorAll('.news-reports-lines li')).map((li) => li.textContent?.trim() ?? '');

  function choose(id: string) {
    const el = select();
    el.value = id;
    el.dispatchEvent(new Event('change'));
    fixture.detectChanges();
  }

  it('reads each selected report organisation, names it, and lists the organisation shows', async () => {
    await open();
    expect(text('.news-reports-title')).toContain('Move 2 selected reports');
    expect(text('.news-reports-organisation')).toContain('The Desk');
    expect(Array.from(select().options).map((o) => o.textContent?.trim())).toEqual(['Choose a show', 'Morning Show', 'Evening Show']);
    expect(select().getAttribute('aria-describedby')).toContain(root().querySelector('.news-reports-help')!.id);
  });

  it('refuses a selection that spans organisations with a message naming them, and sends nothing', async () => {
    await open({ [r1]: orgA, [r2]: orgB });
    const blocked = root().querySelector('.news-reports-blocked')!;
    expect(blocked.getAttribute('role')).toBe('alert');
    expect(blocked.textContent).toContain('different news organisations');
    expect(blocked.textContent).toContain('The Desk');
    expect(blocked.textContent).toContain('Other Desk');
    expect(moveButton()).toBeNull();
    expect(returnButton()).toBeNull();
  });

  it('blocks and names the reports whose organisation could not be read', async () => {
    await open({ [r1]: orgA, [r2]: 'error' });
    expect(text('.news-reports-blocked')).toContain('Report Two');
    expect(moveButton()).toBeNull();
  });

  it('keeps Move disabled until a show is chosen, then POSTs newsshow/{id}/reports/move with every selected id', async () => {
    await open();
    expect(moveButton().disabled).toBe(true);
    choose(showA);
    expect(moveButton().disabled).toBe(false);
    moveButton().click();
    const req = await expectSoon(api(`/newsshow/${showA}/reports/move`), 'POST');
    expect(req.request.body).toEqual({ reportIds: [r1, r2] });
    req.flush(outcome(), accepted);
    await settle();
    expect(text('.news-reports-status')).toContain('2 of 2 reports moved to Morning Show');
    expect(lines()).toEqual(['Report One moved to Morning Show.', 'Report Two moved to Morning Show.']);
    expect(changed).toHaveBeenCalledWith(expect.objectContaining({ movedReportIds: [r1, r2] }));
  });

  it('does not bind the outcome as a report: it announces it and leaves the re-GET to the host', async () => {
    await open();
    choose(showA);
    moveButton().click();
    (await expectSoon(api(`/newsshow/${showA}/reports/move`), 'POST')).flush(outcome(), accepted);
    await settle();
    TestBed.inject(HttpTestingController).expectNone((r) => r.method === 'GET' && r.url.includes('/newsreport/'));
  });

  it('reports a partial 202 per report: moved, already there and not confirmed', async () => {
    await open({ [r1]: orgA, [r2]: orgA, [r3]: orgA }, shows, [...reports, { id: r3, title: 'Report Three' }]);
    choose(showA);
    moveButton().click();
    (await expectSoon(api(`/newsshow/${showA}/reports/move`), 'POST'))
      .flush(outcome({ movedReportIds: [r1], alreadyMovedReportIds: [r2], notFoundReportIds: [r3] }), accepted);
    await settle();
    expect(text('.news-reports-status')).toContain('1 of 3 reports moved');
    expect(text('.news-reports-status')).toContain('1 already there');
    expect(text('.news-reports-status')).toContain('1 not moved');
    expect(lines()).toEqual([
      'Report One moved to Morning Show.',
      'Report Two was already on Morning Show.',
      'Report Three was not found. It may have been deleted.'
    ]);
  });

  it('shows saving, disables both actions while sending and ignores a second click', async () => {
    await open();
    choose(showA);
    moveButton().click();
    fixture.detectChanges();
    expect(moveButton().disabled).toBe(true);
    expect(returnButton().disabled).toBe(true);
    expect(root().querySelector('mat-spinner')).not.toBeNull();
    expect(root().querySelector('.news-reports-card')!.getAttribute('aria-busy')).toBe('true');
    moveButton().click();
    returnButton().click();
    (await expectSoon(api(`/newsshow/${showA}/reports/move`), 'POST')).flush(outcome(), accepted);
    await settle();
    expect(root().querySelector('mat-spinner')).toBeNull();
  });

  it('Return to desk POSTs newsshow/reports/clear with every selected id', async () => {
    await open();
    returnButton().click();
    const req = await expectSoon(api('/newsshow/reports/clear'), 'POST');
    expect(req.request.body).toEqual({ reportIds: [r1, r2] });
    req.flush(outcome({ targetNewsShowId: null, targetNewsShowName: null }), accepted);
    await settle();
    expect(text('.news-reports-status')).toContain('moved to the desk');
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it('a 409 refuses the whole batch: lists the conflicting report, says nothing moved and does not emit changed', async () => {
    await open();
    choose(showB);
    moveButton().click();
    (await expectSoon(api(`/newsshow/${showB}/reports/move`), 'POST'))
      .flush(outcome({ targetNewsShowName: 'Evening Show', movedReportIds: [], conflictReportIds: [r2] }), { status: 409, statusText: 'Conflict' });
    await settle();
    expect(text('.news-reports-error')).toContain('Nothing was moved');
    expect(text('.news-reports-error')).toContain('1 cannot be moved');
    expect(lines()).toEqual(['Report One was not changed.', 'Report Two cannot move to Evening Show.']);
    expect(retryButton()).toBeNull();
    expect(changed).not.toHaveBeenCalled();
    expect(moveButton().disabled).toBe(false);
  });

  it('a 404 lists the report that was not found and moves nothing', async () => {
    await open();
    choose(showA);
    moveButton().click();
    (await expectSoon(api(`/newsshow/${showA}/reports/move`), 'POST'))
      .flush(outcome({ movedReportIds: [], notFoundReportIds: [r1] }), { status: 404, statusText: 'Not Found' });
    await settle();
    expect(text('.news-reports-error')).toContain('1 not found');
    expect(lines()[0]).toBe('Report One was not found. It may have been deleted.');
    expect(changed).not.toHaveBeenCalled();
  });

  it('offers Retry for a retryable 409 lease and re-sends the same move', async () => {
    await open();
    choose(showA);
    moveButton().click();
    (await expectSoon(api(`/newsshow/${showA}/reports/move`), 'POST'))
      .flush(outcome({ movedReportIds: [], error: 'Another move is running', retryable: true }), { status: 409, statusText: 'Conflict' });
    await settle();
    expect(text('.news-reports-error')).toContain('Another move is running');
    retryButton()!.click();
    (await expectSoon(api(`/newsshow/${showA}/reports/move`), 'POST')).flush(outcome(), accepted);
    await settle();
    expect(root().querySelector('.news-reports-error')).toBeNull();
    expect(text('.news-reports-status')).toContain('2 of 2 reports moved');
  });

  it('shows the API message on a 400', async () => {
    await open();
    choose(showA);
    moveButton().click();
    (await expectSoon(api(`/newsshow/${showA}/reports/move`), 'POST'))
      .flush({ message: 'Report ids are required' }, { status: 400, statusText: 'Bad Request' });
    await settle();
    expect(text('.news-reports-error')).toContain('Report ids are required');
  });

  it('on a 500 says the move did not finish, offers Retry to resume and asks the host to re-GET every selected report', async () => {
    await open();
    choose(showA);
    moveButton().click();
    (await expectSoon(api(`/newsshow/${showA}/reports/move`), 'POST'))
      .flush(outcome({ movedReportIds: [], error: 'Move did not finish' }), { status: 500, statusText: 'Server Error' });
    await settle();
    expect(text('.news-reports-error')).toContain('did not finish');
    expect(retryButton()).not.toBeNull();
    expect(refetch).toHaveBeenCalledWith([r1, r2]);
  });

  it('keeps Return to desk available and says so when the shows cannot be listed', async () => {
    await open(undefined, 'error');
    expect(text('.news-reports-error')).toContain('Could not load');
    expect(select().disabled).toBe(true);
    expect(returnButton().disabled).toBe(false);
  });

  it('says the organisation has no shows when the list is empty', async () => {
    await open(undefined, []);
    expect(text('.news-reports-empty')).toContain('no news shows');
    expect(moveButton().disabled).toBe(true);
  });

  it('disables everything while the host is busy', async () => {
    await open(undefined, shows, reports, true);
    choose(showA);
    expect(moveButton().disabled).toBe(true);
    expect(returnButton().disabled).toBe(true);
  });

  it('blocks more than 500 reports without calling the API', async () => {
    const many = Array.from({ length: 501 }, (_, i) => ({ id: `id-${i}`, title: `T${i}` }));
    fixture = TestBed.createComponent(NewsReportsMoveComponent);
    fixture.componentRef.setInput('reports', many);
    fixture.detectChanges();
    for (const r of many) {
      (await expectSoon(api(`/newsreport/${r.id}`), 'GET')).flush({ id: r.id, newsOrganisationId: orgA, newsOrganisationName: 'The Desk' });
    }
    await settle();
    expect(text('.news-reports-blocked')).toContain('at most 500');
    TestBed.inject(HttpTestingController).expectNone((r) => r.url.includes('/shows'));
  });

  it('reads at most 8 report organisations at once, and the rest as those are answered', async () => {
    const many = Array.from({ length: 20 }, (_, i) => ({ id: `id-${i}`, title: `T${i}` }));
    fixture = TestBed.createComponent(NewsReportsMoveComponent);
    fixture.componentRef.setInput('reports', many);
    fixture.detectChanges();
    await settle();
    const http = TestBed.inject(HttpTestingController);
    const pending = () => http.match((r) => r.url.includes('/newsreport/'));
    const answer = (req: TestRequest) => req.flush({ newsOrganisationId: orgA, newsOrganisationName: 'The Desk' });
    let batch = pending();
    const sizes: number[] = [];
    while (batch.length > 0) {
      sizes.push(batch.length);
      batch.forEach(answer);
      await settle();
      batch = pending();
    }
    expect(sizes).toEqual([8, 8, 4]);
    (await expectSoon(api(`/newsorganisation/${orgA}/shows`), 'GET')).flush(shows);
  });

  it('Close asks the host to dismiss the panel', async () => {
    await open();
    const closed = vi.fn();
    fixture.componentInstance.closed.subscribe(() => closed());
    root().querySelector<HTMLButtonElement>('button.close-reports-move')!.click();
    expect(closed).toHaveBeenCalledTimes(1);
  });

  it('links the error region for assistive tech and moves focus to the outcome', async () => {
    await open();
    choose(showA);
    moveButton().click();
    (await expectSoon(api(`/newsshow/${showA}/reports/move`), 'POST'))
      .flush(outcome({ movedReportIds: [], conflictReportIds: [r1] }), { status: 409, statusText: 'Conflict' });
    await settle();
    const error = root().querySelector<HTMLElement>('.news-reports-error')!;
    expect(error.getAttribute('role')).toBe('alert');
    expect(moveButton().getAttribute('aria-describedby')).toContain(error.id);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(document.activeElement).toBe(root().querySelector('.news-reports-outcome'));
  });

  it('Retry after the selection changed re-sends the reports the command was sent for (website #838)', async () => {
    await open();
    choose(showA);
    await settle();
    (root().querySelector('.move-reports-to-news-show') as HTMLButtonElement).click();
    const first = await expectSoon(api(`/newsshow/${showA}/reports/move`), 'POST');
    first.flush({}, { status: 500, statusText: 'Server Error' });
    await settle();
    fixture.componentRef.setInput('reports', [{ id: r3, title: 'Report Three' }]);
    await settle();
    (await expectSoon(api(`/newsreport/${r3}`), 'GET')).flush({ id: r3, newsOrganisationId: orgB, newsOrganisationName: 'Other' });
    await settle();
    (await expectSoon(api(`/newsorganisation/${orgB}/shows`), 'GET')).flush([]);
    await settle();

    (root().querySelector('.retry-reports-move') as HTMLButtonElement).click();

    const again = await expectSoon(api(`/newsshow/${showA}/reports/move`), 'POST');
    expect(again.request.body).toEqual({ reportIds: [r1, r2] });
    again.flush(outcome(), accepted);
    await settle();
    expect(text('.news-reports-lines')).toContain('Report One');
    expect(text('.news-reports-lines')).not.toContain('Report Three');
  });

  it('lists what a 500 had already written, and re-reads after a lost response (website #838)', async () => {
    await open();
    choose(showA);
    await settle();
    (root().querySelector('.move-reports-to-news-show') as HTMLButtonElement).click();
    (await expectSoon(api(`/newsshow/${showA}/reports/move`), 'POST'))
      .flush({ movedReportIds: [r1] }, { status: 500, statusText: 'Server Error' });
    await settle();
    expect(text('.news-reports-lines')).toContain('Report One moved to Morning Show.');
    expect(text('.news-reports-lines')).toContain('Report Two was not confirmed');

    refetch.mockClear();
    (root().querySelector('.retry-reports-move') as HTMLButtonElement).click();
    (await expectSoon(api(`/newsshow/${showA}/reports/move`), 'POST')).error(new ProgressEvent('error'), { status: 0 });
    await settle();
    expect(refetch).toHaveBeenCalledWith([r1, r2]);
  });

  it('does not offer a removed show as a target', async () => {
    await open(undefined, [...shows, { id: orgB, name: 'Gone Show', removed: true } as NewsShowDto]);

    expect(text('.news-reports-select')).not.toContain('Gone Show');
    expect(text('.news-reports-select')).toContain('Evening Show');
  });
});
