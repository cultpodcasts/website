import { HttpErrorResponse, HttpResponse } from '@angular/common/http';
import { PLATFORM_ID, provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { of, Subject, throwError } from 'rxjs';
import { StagedSubmissionLauncher } from '../staged-submission-launcher.service';
import { SignedOutQueueComponent } from './signed-out-queue.component';
import { SignedOutQueueService, SignedOutSubmission, SignedOutSubmissionList } from './signed-out-queue.service';

/** Website #825 (Api#353): the signed-out queue on /pending and "Promote to pending". */
describe('SignedOutQueueComponent', () => {
  let fixture: ComponentFixture<SignedOutQueueComponent>;
  let service: { list: ReturnType<typeof vi.fn>; promote: ReturnType<typeof vi.fn>; dismiss: ReturnType<typeof vi.fn> };
  let dialogOpen: ReturnType<typeof vi.fn>;
  let confirmed: boolean;
  let launcher: { open: ReturnType<typeof vi.fn> };
  let snack: ReturnType<typeof vi.fn>;
  let changed: ReturnType<typeof vi.fn<() => void>>;

  const row = (id: number, url = `https://example.test/${id}`): SignedOutSubmission =>
    ({ id, url, createdAt: '2026-12-20T10:11:12.000Z' });
  const page = (submissions: SignedOutSubmission[], hasMore = false) => of({ submissions, hasMore });
  const fail = (status: number, body: unknown = {}) => throwError(() => new HttpErrorResponse({ status, error: body }));
  const answer = (body: unknown) => of(new HttpResponse({ status: 200, body }));

  const root = () => fixture.nativeElement as HTMLElement;
  const q = (selector: string) => root().querySelector<HTMLElement>(selector);
  const rows = () => Array.from(root().querySelectorAll<HTMLElement>('.signed-out-row'));

  async function settle() {
    fixture.detectChanges();
    await fixture.whenStable();
    await new Promise<void>(resolve => setTimeout(resolve, 0));
    fixture.detectChanges();
  }

  async function create() {
    fixture = TestBed.createComponent(SignedOutQueueComponent);
    fixture.componentInstance.changed.subscribe(() => changed());
    await settle();
  }

  async function promote(index = 0) {
    rows()[index].querySelector<HTMLButtonElement>('button.promote')!.click();
    await settle();
  }

  beforeEach(() => {
    TestBed.resetTestingModule();
    service = { list: vi.fn().mockReturnValue(page([row(2), row(1)])), promote: vi.fn(), dismiss: vi.fn() };
    confirmed = true;
    dialogOpen = vi.fn().mockImplementation(() => ({ afterClosed: () => of({ result: confirmed }) }));
    launcher = { open: vi.fn().mockResolvedValue({ result: 'closed' }) };
    snack = vi.fn();
    changed = vi.fn<() => void>();
    TestBed.configureTestingModule({
      imports: [SignedOutQueueComponent],
      providers: [
        provideZonelessChangeDetection(),
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: SignedOutQueueService, useValue: service },
        { provide: StagedSubmissionLauncher, useValue: launcher },
        { provide: MatSnackBar, useValue: { open: snack } },
        { provide: MatDialog, useValue: { open: dialogOpen } }
      ]
    });
  });

  it('lists the rows, linking only http and https URLs', async () => {
    service.list.mockReturnValue(page([
      row(4, 'https://example.test/a'), row(3, 'HTTP://example.test/b'), row(2, 'javascript:alert(1)'), row(1, 'not a url')
    ]));
    await create();

    expect(rows().map(r => r.querySelector('a') !== null)).toEqual([true, true, false, false]);
    expect(rows()[2].textContent).toContain('javascript:alert(1)');
    expect(rows()[0].querySelector('a')!.getAttribute('rel')).toBe('noopener noreferrer');
  });

  it('hides entirely when the list route answers 404', async () => {
    service.list.mockReturnValue(fail(404));
    await create();

    expect(q('.signed-out')).toBeNull();
  });

  it('says the queue is unavailable on 503 and offers Try again', async () => {
    service.list.mockReturnValue(fail(503));
    await create();

    expect(q('[role="alert"]')!.textContent).toContain('unavailable');
    service.list.mockReturnValue(page([row(1)]));
    q('button.retry')!.click();
    await settle();
    expect(rows()).toHaveLength(1);
    expect(q('[role="alert"]')).toBeNull();
  });

  it('Staged: re-reads the queue, tells the page and opens the Add dialog on the new item', async () => {
    service.promote.mockReturnValue(answer({ outcome: 'Staged', staged: { id: 'st-1' } }));
    await create();
    service.list.mockReturnValue(page([row(1)]));

    await promote();

    expect(service.promote).toHaveBeenCalledWith(2);
    expect(service.list).toHaveBeenCalledTimes(2);
    expect(rows()).toHaveLength(1);
    expect(launcher.open).toHaveBeenCalledWith('st-1');
    expect(changed).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['AlreadyStaged', 'already pending'],
    ['AlreadyInCatalogue', 'already in the catalogue'],
    ['AlreadyPromoted', 'already promoted']
  ])('%s: says so, re-reads and opens nothing', async (outcome, message) => {
    service.promote.mockReturnValue(answer({ outcome }));
    await create();

    await promote();

    expect(snack.mock.calls[0][0].toLowerCase()).toContain(message);
    expect(launcher.open).not.toHaveBeenCalled();
    expect(service.list).toHaveBeenCalledTimes(2);
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it.each([
    [422, { outcome: 'Rejected', message: 'BBC News links are not accepted.' }, 'BBC News links are not accepted.'],
    [409, { outcome: 'InProgress' }, 'Try again'],
    [503, {}, 'unavailable']
  ])('a %i keeps the row and says why on it', async (status, body, message) => {
    service.promote.mockReturnValue(fail(status as number, body));
    await create();

    await promote();

    expect(rows()).toHaveLength(2);
    expect(rows()[0].querySelector('[role="alert"]')!.textContent).toContain(message);
    expect(launcher.open).not.toHaveBeenCalled();
  });

  it('a 404 on promote re-reads the queue and says it was not promoted', async () => {
    service.promote.mockReturnValue(fail(404));
    await create();

    await promote();

    expect(snack.mock.calls[0][0]).toContain('Not promoted');
    expect(service.list).toHaveBeenCalledTimes(2);
  });

  it('Load more asks for rows before the last id and appends them', async () => {
    service.list.mockReturnValue(page([row(9), row(8)], true));
    await create();
    service.list.mockReturnValue(page([row(7)]));

    q('button.load-more')!.click();
    await settle();

    expect(service.list).toHaveBeenLastCalledWith(8);
    expect(rows()).toHaveLength(3);
    expect(q('button.load-more')).toBeNull();
  });

  const loadMore = () => q('button.load-more') as HTMLButtonElement;
  const retry = () => q('button.retry') as HTMLButtonElement;
  const ids = () => rows().map(r => Number(r.dataset['submissionId']));

  it('a second Load more while the first is pending reads and appends the page once', async () => {
    service.list.mockReturnValue(page([row(9), row(8)], true));
    await create();
    const pending = new Subject<SignedOutSubmissionList>();
    service.list.mockReturnValue(pending);

    loadMore().click();
    loadMore().click();
    await settle();
    expect(loadMore().disabled).toBe(true);
    loadMore().click();
    pending.next({ submissions: [row(7)], hasMore: true });
    pending.complete();
    await settle();

    expect(service.list).toHaveBeenCalledTimes(2);
    expect(ids()).toEqual([9, 8, 7]);
    expect(loadMore().disabled).toBe(false);
  });

  it('drops a Load more page that arrives after a promote re-read the queue', async () => {
    service.list.mockReturnValue(page([row(9), row(8)], true));
    service.promote.mockReturnValue(answer({ outcome: 'AlreadyPromoted' }));
    await create();
    const older = new Subject<SignedOutSubmissionList>();
    service.list.mockReturnValue(older);
    loadMore().click();
    await settle();
    service.list.mockReturnValue(page([row(8)], true));

    await promote();
    older.next({ submissions: [row(7)], hasMore: false });
    older.complete();
    await settle();

    expect(ids()).toEqual([8]);
    expect(loadMore().disabled).toBe(false);
  });

  it('a promote re-reads as many pages as were loaded', async () => {
    service.list.mockReturnValue(page([row(9), row(8)], true));
    service.promote.mockReturnValue(answer({ outcome: 'AlreadyPromoted' }));
    await create();
    service.list.mockReturnValue(page([row(7), row(6)], true));
    loadMore().click();
    await settle();
    service.list.mockClear();
    service.list.mockImplementation((before?: number) =>
      before === undefined ? page([row(8), row(7)], true) : page([row(6), row(5)], true));

    await promote();

    expect(service.list.mock.calls).toEqual([[undefined], [7]]);
    expect(ids()).toEqual([8, 7, 6, 5]);
    expect(loadMore()).not.toBeNull();
  });

  it('the re-read stops early when the queue has fewer pages than were loaded', async () => {
    service.list.mockReturnValue(page([row(9)], true));
    service.promote.mockReturnValue(answer({ outcome: 'AlreadyPromoted' }));
    await create();
    service.list.mockReturnValue(page([row(8)]));
    loadMore().click();
    await settle();
    service.list.mockClear();

    await promote();

    expect(service.list).toHaveBeenCalledTimes(1);
    expect(ids()).toEqual([8]);
  });

  it('while Try again is reading, offers no second read and does not call the queue empty', async () => {
    service.list.mockReturnValue(fail(503));
    await create();
    const pending = new Subject<SignedOutSubmissionList>();
    service.list.mockReturnValue(pending);
    service.list.mockClear();

    retry().click();
    await settle();

    expect(service.list).toHaveBeenCalledTimes(1);
    expect(retry()).toBeNull();
    expect(q('.signed-out__empty')).toBeNull();
    pending.next({ submissions: [row(9)], hasMore: false });
    pending.complete();
    await settle();
    expect(q('[role="alert"]')).toBeNull();
    expect(ids()).toEqual([9]);
  });

  describe('business rule: every signed-out link can be dismissed, after a confirm (#848)', () => {
    async function dismiss(index = 0) {
      rows()[index].querySelector<HTMLButtonElement>('button.dismiss')!.click();
      await settle();
    }

    it('offers Dismiss on every row, linked or not', async () => {
      service.list.mockReturnValue(page([row(2, 'javascript:alert(1)'), row(1)]));
      await create();

      expect(rows().map(r => r.querySelector('button.dismiss') !== null)).toEqual([true, true]);
    });

    it('asks first, naming the link, then dismisses and re-reads', async () => {
      service.dismiss.mockReturnValue(of(new HttpResponse({ status: 202 })));
      await create();
      service.list.mockReturnValue(page([row(1)]));

      await dismiss();

      expect(dialogOpen.mock.calls[0][1].data.question).toContain('https://example.test/2');
      expect(service.dismiss).toHaveBeenCalledWith(2);
      expect(ids()).toEqual([1]);
    });

    it('does nothing when the confirm is declined', async () => {
      confirmed = false;
      await create();

      await dismiss();

      expect(service.dismiss).not.toHaveBeenCalled();
      expect(service.list).toHaveBeenCalledTimes(1);
    });

    it('a 404 says the link had already gone and re-reads', async () => {
      service.dismiss.mockReturnValue(fail(404));
      await create();

      await dismiss();

      expect(snack.mock.calls[0][0]).toContain('gone from the queue');
      expect(service.list).toHaveBeenCalledTimes(2);
    });

    it.each([[503, 'unavailable'], [500, 'Could not dismiss']])('a %i keeps the row and says why on it', async (status, message) => {
      service.dismiss.mockReturnValue(fail(status as number));
      await create();

      await dismiss();

      expect(rows()).toHaveLength(2);
      expect(rows()[0].querySelector('[role="alert"]')!.textContent).toContain(message);
    });
  });
});
