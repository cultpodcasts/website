import { HttpErrorResponse, HttpResponse } from '@angular/common/http';
import { PLATFORM_ID, provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatSnackBar } from '@angular/material/snack-bar';
import { of, throwError } from 'rxjs';
import { StagedSubmissionLauncher } from '../staged-submission-launcher.service';
import { SignedOutQueueComponent } from './signed-out-queue.component';
import { SignedOutQueueService, SignedOutSubmission } from './signed-out-queue.service';

/** Website #825 (Api#353): the signed-out queue on /pending and "Promote to pending". */
describe('SignedOutQueueComponent', () => {
  let fixture: ComponentFixture<SignedOutQueueComponent>;
  let service: { list: ReturnType<typeof vi.fn>; promote: ReturnType<typeof vi.fn> };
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
    service = { list: vi.fn().mockReturnValue(page([row(2), row(1)])), promote: vi.fn() };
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
        { provide: MatSnackBar, useValue: { open: snack } }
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
});
