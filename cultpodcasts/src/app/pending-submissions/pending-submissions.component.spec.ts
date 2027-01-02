import type { StagedSubmissionDto } from '@cultpodcasts/contracts';
import { HttpErrorResponse, HttpResponse } from '@angular/common/http';
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { of, ReplaySubject, Subject, throwError } from 'rxjs';
import { AuthServiceWrapper } from '../auth-service-wrapper.class';
import { StagedSubmissionLauncher } from '../staged-submission-launcher.service';
import { StagedSubmissionService } from '../staged-submission.service';
import { stagedIds } from '../submit-url-contract';
import { PendingSubmissionsComponent } from './pending-submissions.component';
import { SignedOutQueueService } from '../signed-out-queue/signed-out-queue.service';

function stagedItem(over: Partial<StagedSubmissionDto> = {}): StagedSubmissionDto {
  return {
    id: stagedIds.stagedId,
    state: 'Staged',
    source: 'Website',
    submittedUrl: 'https://www.youtube.com/watch?v=stagedownr01',
    normalisedUrls: ['https://www.youtube.com/watch?v=stagedownr01'],
    etag: '"etag-1"',
    service: 'youtube',
    createdAt: '2026-12-16T10:00:00Z',
    updatedAt: '2026-12-16T10:00:00Z',
    expiresAt: '2026-12-30T10:00:00Z',
    guess: { kind: 'NewsReport', confidence: 'Medium' },
    scraped: { title: 'A report', services: {} },
    returns: [],
    ...over
  };
}

const second = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';

describe('PendingSubmissionsComponent', () => {
  let fixture: ComponentFixture<PendingSubmissionsComponent>;
  let service: Record<'list' | 'discard' | 'approve' | 'returnToSubmitter' | 'commitHighConfidence', ReturnType<typeof vi.fn>>;
  let launcher: { open: ReturnType<typeof vi.fn>; announceAdded: ReturnType<typeof vi.fn> };
  let confirm: ReturnType<typeof vi.fn>;
  let snack: ReturnType<typeof vi.fn>;
  let roleStream: ReplaySubject<string[]>;

  const root = () => fixture.nativeElement as HTMLElement;
  const q = <T extends Element = HTMLElement>(selector: string) => root().querySelector<T>(selector);
  const qa = (selector: string) => Array.from(root().querySelectorAll<HTMLElement>(selector));
  const buttonIn = (row: Element | null, label: string) =>
    Array.from(row?.querySelectorAll('button') ?? []).find(b => b.textContent?.trim() === label) as HTMLButtonElement | undefined;

  async function settle() {
    fixture.detectChanges();
    await fixture.whenStable();
    // The page chains several awaited calls: let them all finish before reading the DOM.
    await new Promise<void>(resolve => setTimeout(resolve, 0));
    fixture.detectChanges();
  }

  async function create(roles: string[], items: StagedSubmissionDto[] | HttpErrorResponse) {
    service.list.mockReturnValue(Array.isArray(items) ? of(items) : throwError(() => items));
    roleStream.next(roles);
    fixture = TestBed.createComponent(PendingSubmissionsComponent);
    await settle();
  }

  async function type(selector: string, value: string) {
    const input = q<HTMLInputElement>(selector)!;
    input.value = value;
    input.dispatchEvent(new Event('input'));
    await settle();
  }

  beforeEach(() => {
    service = {
      list: vi.fn(),
      discard: vi.fn().mockReturnValue(of(new HttpResponse({ status: 202 }))),
      approve: vi.fn().mockReturnValue(of(new HttpResponse({ status: 202, body: { outcome: 'Committed', parentCreated: false } }))),
      returnToSubmitter: vi.fn().mockReturnValue(of(new HttpResponse({ status: 202, body: { outcome: 'Returned', parentCreated: false } }))),
      commitHighConfidence: vi.fn()
    };
    roleStream = new ReplaySubject<string[]>(1);
    launcher = { open: vi.fn().mockResolvedValue(undefined), announceAdded: vi.fn() };
    confirm = vi.fn().mockReturnValue({ afterClosed: () => of({ result: true }) });
    snack = vi.fn();
    TestBed.configureTestingModule({
      imports: [PendingSubmissionsComponent],
      providers: [
        provideZonelessChangeDetection(),
        { provide: AuthServiceWrapper, useFactory: () => ({ roles: roleStream, userSubject: signal('auth0|me') }) },
        { provide: StagedSubmissionService, useValue: service },
        { provide: SignedOutQueueService, useValue: { list: () => of({ submissions: [], hasMore: false }), promote: vi.fn() } },
        { provide: StagedSubmissionLauncher, useValue: launcher },
        { provide: MatDialog, useValue: { open: confirm } },
        { provide: MatSnackBar, useValue: { open: snack } }
      ]
    });
  });

  it.each([['Curator', true], ['SupervisedCurator', true], ['Submitter', false], ['Supervisor', false]])(
    'the signed-out queue is shown to curate holders only (%s)', async (role, shown) => {
      await create([role as string], []);
      expect(q('app-signed-out-queue') !== null).toBe(shown);
    });

  it('lists each waiting item with its URL, guess, source, created and expires in UK time, and Resume and Discard', async () => {
    await create(['Curator'], [stagedItem(), stagedItem({ id: 'x', state: 'Committed' })]);
    const rows = qa('.pending-row');
    expect(rows).toHaveLength(1);
    const row = rows[0];
    expect(row.querySelector('.pending-row__url a')?.getAttribute('href')).toBe('https://www.youtube.com/watch?v=stagedownr01');
    expect(row.textContent).toContain('News report · Medium');
    expect(row.textContent).toContain('Website');
    expect(row.textContent).toContain('Created 16 Dec 2026 10:00');
    expect(row.textContent).toContain('Expires 30 Dec 2026 10:00');
    expect(buttonIn(row, 'Resume')).toBeDefined();
    expect(buttonIn(row, 'Discard')).toBeDefined();
    expect(q('#pending-count')?.textContent).toContain('1 waiting');
  });

  it('a supervisor can Resume a supervised Discovery pick with no refusal, and is told bulk add leaves it out (#953)', async () => {
    const pick = Object.assign(stagedItem({
      source: 'Discovery',
      guess: { kind: 'Episode', confidence: 'High' },
      submittedBy: { subject: 'auth0|supervised', permission: 'curate:supervised' }
    }), { supervisorCreates: true });
    await create(['Curator', 'Admin'], [pick]);
    const row = q('.pending-row');
    expect(row?.querySelector('.pending-row__blocked')).toBeNull();
    buttonIn(row, 'Resume')!.click();
    expect(launcher.open).toHaveBeenCalledWith(pick.id);
    expect(q('#add-all-high')).toBeNull();
    expect(q('#bulk-left-out')?.textContent).toContain('1 high-confidence');
  });

  it('with the server flag off (the list answers 404) shows an empty list and no error', async () => {
    await create(['Curator'], new HttpErrorResponse({ status: 404 }));
    expect(q('#pending-empty')).not.toBeNull();
    expect(q('#load-error')).toBeNull();
    expect(qa('.pending-row')).toHaveLength(0);
  });

  it('shows an error with Try again when the list fails for another reason', async () => {
    await create(['Curator'], new HttpErrorResponse({ status: 500 }));
    expect(q('#load-error')?.textContent).toContain('could not be loaded');
  });

  it('Resume opens the Add dialog on that item and reloads the list once it was committed', async () => {
    launcher.open.mockResolvedValue({ result: 'committed', stagedId: stagedIds.stagedId });
    await create(['Curator'], [stagedItem()]);
    service.list.mockReturnValue(of([]));
    buttonIn(q('.pending-row'), 'Resume')!.click();
    await settle();
    expect(launcher.open).toHaveBeenCalledWith(stagedIds.stagedId);
    expect(service.list).toHaveBeenCalledTimes(2);
    expect(q('#pending-empty')).not.toBeNull();
  });

  it('closing the dialog without a change keeps the item and does not reload', async () => {
    launcher.open.mockResolvedValue({ result: 'closed', stagedId: stagedIds.stagedId });
    await create(['Curator'], [stagedItem()]);
    buttonIn(q('.pending-row'), 'Resume')!.click();
    await settle();
    expect(service.list).toHaveBeenCalledTimes(1);
    expect(qa('.pending-row')).toHaveLength(1);
  });

  it('Discard can be confirmed without a reason', async () => {
    await create(['Curator'], [stagedItem()]);
    buttonIn(q('.pending-row'), 'Discard')!.click();
    await settle();
    buttonIn(q('.pending-row'), 'Confirm discard')!.click();
    await settle();
    expect(service.discard).toHaveBeenCalledWith(stagedIds.stagedId, '');
  });

  it('Discard takes an optional reason, then discards and GETs the list again (command, then query)', async () => {
    await create(['Curator'], [stagedItem()]);
    service.list.mockReturnValue(of([]));
    buttonIn(q('.pending-row'), 'Discard')!.click();
    await settle();
    await type('.pending-row__panel input', 'Not a cult');
    buttonIn(q('.pending-row'), 'Confirm discard')!.click();
    await settle();
    expect(service.discard).toHaveBeenCalledWith(stagedIds.stagedId, 'Not a cult');
    expect(service.list).toHaveBeenCalledTimes(2);
    expect(snack.mock.calls[0][0]).toBe('Discarded.');
    expect(qa('.pending-row')).toHaveLength(0);
  });

  it('Keep closes the discard panel and calls nothing', async () => {
    await create(['Curator'], [stagedItem()]);
    buttonIn(q('.pending-row'), 'Discard')!.click();
    await settle();
    buttonIn(q('.pending-row'), 'Keep')!.click();
    await settle();
    expect(q('.pending-row__panel')).toBeNull();
    expect(service.discard).not.toHaveBeenCalled();
  });

  it('a Submitter sees the heading for their own items, with Discard but no Resume and no bulk control', async () => {
    await create(['Submitter'], [stagedItem({ source: 'Discovery', guess: { kind: 'Episode', confidence: 'High' } })]);
    expect(q('h1')?.textContent).toContain('My pending submissions');
    const row = q('.pending-row');
    expect(buttonIn(row, 'Discard')).toBeDefined();
    expect(buttonIn(row, 'Resume')).toBeUndefined();
    expect(q('#add-all-high')).toBeNull();
  });

  describe('supervisor review', () => {
    const awaiting = stagedItem({ state: 'AwaitingSupervisorReview', etag: '"etag-7"' });

    it('shows Approve and Return on an item awaiting review, and approving sends the ETag then reloads', async () => {
      await create(['Supervisor'], [awaiting]);
      const row = q('.pending-row');
      expect(row?.textContent).toContain('Awaiting supervisor review');
      expect(buttonIn(row, 'Resume')).toBeUndefined();
      service.list.mockReturnValue(of([]));
      buttonIn(row, 'Approve')!.click();
      await settle();
      expect(service.approve).toHaveBeenCalledWith(stagedIds.stagedId, '"etag-7"');
      expect(service.list).toHaveBeenCalledTimes(2);
      expect(launcher.announceAdded).toHaveBeenCalledWith({ outcome: 'Committed', parentCreated: false }, 'Approved and added.');
    });

    it('Return needs a reason, sends it with the ETag, and says it went back to the submitter', async () => {
      await create(['Supervisor'], [awaiting]);
      service.list.mockReturnValue(of([stagedItem({ etag: '"etag-8"' })]));
      buttonIn(q('.pending-row'), 'Return')!.click();
      await settle();
      expect(buttonIn(q('.pending-row'), 'Confirm return')!.disabled).toBe(true);
      await type('.pending-row__panel input', 'Wrong show');
      buttonIn(q('.pending-row'), 'Confirm return')!.click();
      await settle();
      expect(service.returnToSubmitter).toHaveBeenCalledWith(stagedIds.stagedId, '"etag-7"', 'Wrong show');
      expect(snack.mock.calls[0][0]).toBe('Returned to the submitter.');
      expect(q('.pending-row')?.getAttribute('data-state')).toBe('Staged');
    });

    it('a stale ETag (412) says the item changed on its row and reloads the list', async () => {
      service.approve.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 412 })));
      await create(['Supervisor'], [awaiting]);
      buttonIn(q('.pending-row'), 'Approve')!.click();
      await settle();
      expect(q('.row-error')?.textContent).toContain('changed');
      expect(service.list).toHaveBeenCalledTimes(2);
    });

    it('a SupervisedCurator never gets Approve or Return', async () => {
      await create(['SupervisedCurator', 'Supervisor'], [awaiting]);
      expect(buttonIn(q('.pending-row'), 'Approve')).toBeUndefined();
      expect(buttonIn(q('.pending-row'), 'Return')).toBeUndefined();
    });

    it('shows the supervisor reason on an item that was returned to Staged', async () => {
      await create(['Curator'], [stagedItem({ returns: [{ returnedAt: '2026-12-16T12:00:00Z', reason: 'Wrong show' }] })]);
      expect(q('.pending-row__returned')?.textContent).toContain('Wrong show');
    });
  });

  describe('Add all high-confidence', () => {
    const high = stagedItem({ id: 'h1', source: 'Discovery', guess: { kind: 'Episode', confidence: 'High' }, scraped: { title: 'High one', services: {} } });
    const medium = stagedItem({ id: 'm1', source: 'Discovery', guess: { kind: 'Episode', confidence: 'Medium' }, scraped: { title: 'Medium one', services: {} } });

    it('is offered to a full curator with the count, and not to anybody else', async () => {
      await create(['Curator'], [high, medium]);
      expect(q('#add-all-high')?.textContent).toContain('Add all high-confidence (1)');
      await create(['SupervisedCurator', 'Curator'], [high]);
      expect(q('#add-all-high')).toBeNull();
    });

    it('confirms first: a No answer runs nothing', async () => {
      confirm.mockReturnValue({ afterClosed: () => of({ result: false }) });
      await create(['Curator'], [high]);
      q<HTMLButtonElement>('#add-all-high')!.click();
      await settle();
      expect(confirm).toHaveBeenCalledTimes(1);
      expect(service.commitHighConfidence).not.toHaveBeenCalled();
    });

    it('after confirming shows one outcome per item, leaves Medium listed, and GETs the list again', async () => {
      service.commitHighConfidence.mockReturnValue(of(new HttpResponse({
        status: 200,
        body: [
          { stagedSubmissionId: 'h1', outcome: 'Committed', committed: true, skipped: false },
          { stagedSubmissionId: 'h2', committed: false, skipped: true, reason: 'The parent is not settled.' }
        ]
      })));
      await create(['Curator'], [high, medium]);
      service.list.mockReturnValue(of([medium]));
      q<HTMLButtonElement>('#add-all-high')!.click();
      await settle();
      expect(confirm.mock.calls[0][1].data.question).toContain('Add 1 high-confidence discovery item');
      expect(service.commitHighConfidence).toHaveBeenCalledTimes(1);
      expect(q('#bulk-result')?.textContent).toContain('1 added, 1 left staged.');
      const rows = qa('#bulk-result li');
      expect(rows.map(r => r.getAttribute('data-bulk-status'))).toEqual(['Added', 'Left staged']);
      expect(rows[0].textContent).toContain('High one');
      expect(rows[1].textContent).toContain('The parent is not settled.');
      expect(service.list).toHaveBeenCalledTimes(2);
      expect(qa('.pending-row').map(r => r.getAttribute('data-staged-id'))).toEqual(['m1']);
    });

    it('a refused bulk (403) says so and keeps the list', async () => {
      service.commitHighConfidence.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 403 })));
      await create(['Curator'], [high]);
      q<HTMLButtonElement>('#add-all-high')!.click();
      await settle();
      expect(q('#bulk-result')?.textContent).toContain('You do not have permission');
      expect(qa('.pending-row')).toHaveLength(1);
    });
  });

  describe('Submitter line (RPP #1867, website #784)', () => {
    const withSubmitter = () => stagedItem({ submittedBy: { subject: 'auth0|abc123', permission: 'curate' } } as Partial<StagedSubmissionDto>);

    it('a curator sees the shortened submitter id, the full one on hover, with the permission as secondary text', async () => {
      await create(['Curator'], [withSubmitter()]);
      const line = q('.pending-row__submitter');
      expect(line?.textContent).toContain('Submitter:');
      expect(line?.querySelector('.submitter-subject')?.textContent?.trim()).toBe('Auth0 user …c123');
      expect(line?.querySelector('.submitter-subject')?.getAttribute('title')).toBe('auth0|abc123');
      expect(line?.querySelector('.submitter-permission')?.textContent?.trim()).toBe('(Curator)');
    });

    it('a supervisor sees the submitter line', async () => {
      await create(['Supervisor'], [withSubmitter()]);
      expect(q('.pending-row__submitter .submitter-subject')?.textContent?.trim()).toBe('Auth0 user …c123');
    });

    it('a Submitter-only caller never sees the submitter line, even if the field were present', async () => {
      await create(['Submitter'], [withSubmitter()]);
      expect(qa('.pending-row')).toHaveLength(1);
      expect(q('.pending-row__submitter')).toBeNull();
    });

    it('tolerates a missing submittedBy for a curator: the line reads Unknown and the page still renders', async () => {
      await create(['Curator'], [stagedItem()]);
      expect(q('.pending-row__submitter .submitter-subject')?.textContent?.trim()).toBe('Unknown');
      expect(q('.pending-row__submitter .submitter-permission')).toBeNull();
    });
  });

  describe('business rule: the list says up front when this user cannot Add an item (#849)', () => {
    const by = (subject: string, permission: string) =>
      stagedItem({ submittedBy: { subject, permission } } as Partial<StagedSubmissionDto>);
    const reason = () => q('.pending-row__blocked')?.textContent?.trim() ?? null;

    it.each([
      ['a supervised curator, another person\'s item', ['Curator', 'SupervisedCurator'], by('auth0|other', 'curate:supervised'), 'only the curator who staged it'],
      ['a full curator, a supervised curator\'s item', ['Curator'], by('auth0|other', 'curate:supervised'), 'a supervisor adds it']
    ])('%s: says why, beside Resume', async (_, roles, item, text) => {
      await create(roles, [item]);

      expect(reason()).toContain(text);
      const resume = q('button.resume')!;
      expect(resume.getAttribute('aria-describedby')).toBe(q('.pending-row__blocked')!.id);
    });

    it.each([
      ['a supervised curator, their own item', ['Curator', 'SupervisedCurator'], by('auth0|me', 'curate:supervised')],
      ['a full curator, a Submitter\'s item', ['Curator'], by('auth0|other', 'submit')],
      ['a supervised curator, an item with no submitter', ['SupervisedCurator'], stagedItem()]
    ])('%s: says nothing', async (_, roles, item) => {
      await create(roles, [item]);

      expect(reason()).toBeNull();
      expect(q('button.resume')!.getAttribute('aria-describedby')).toBeNull();
    });
  });

  describe('what a row shows (#954, #956)', () => {
    it('has a still from the YouTube link, and a placeholder when there is none', async () => {
      await create(['Curator'], [
        stagedItem(),
        stagedItem({ id: second, submittedUrl: 'https://example.org/a', normalisedUrls: ['https://example.org/a'] })
      ]);
      const [first, other] = qa('.pending-row');
      expect(first.querySelector('.pending-row__thumb img')?.getAttribute('src'))
        .toBe('https://i.ytimg.com/vi/stagedownr01/hqdefault.jpg');
      expect(other.querySelector('.pending-row__thumb img')).toBeNull();
      expect(other.querySelector('.pending-row__thumb mat-icon')).not.toBeNull();
    });

    it('shows the parent, release, duration, notes, saved choices and why it was guessed', async () => {
      await create(['Curator'], [Object.assign(stagedItem({
        owner: { title: 'Stage Channel' },
        guess: { kind: 'Episode', confidence: 'High', reasons: ['Known channel'] },
        scraped: { title: 'A report', release: '2026-12-01T00:00:00Z', duration: '00:41:07', services: {} }
      }), { submitterNotes: { confidence: 'borderline', submissionNote: 'Have a look' }, choices: { addSubjects: ['Flat Earth'] } })]);
      const row = q('.pending-row')!.textContent!;
      for (const shown of ['Stage Channel', 'Released 1 Dec 2026', 'Duration 00:41:07', 'Why: Known channel', 'Borderline', 'Have a look', 'add subjects Flat Earth']) {
        expect(row).toContain(shown);
      }
    });

    it('leaves no empty labels for an item with nothing more to say', async () => {
      await create(['Curator'], [Object.assign(stagedItem(), { submitterNotes: {}, choices: {} })]);
      for (const selector of ['.pending-row__details', '.pending-row__links', '.pending-row__reasons', '.submitter-notes', '.pending-row__choices']) {
        expect(q(selector)).toBeNull();
      }
    });

    it('reads the description only when asked for', async () => {
      (service as Record<string, ReturnType<typeof vi.fn>>)['get'] = vi.fn()
        .mockReturnValue(of(stagedItem({ scraped: { title: 'A report', description: 'Long words', services: {} } })));
      await create(['Curator'], [stagedItem()]);
      const get = (service as Record<string, ReturnType<typeof vi.fn>>)['get'];
      expect(get).not.toHaveBeenCalled();
      q<HTMLButtonElement>('.show-description')!.click();
      await settle();
      expect(get).toHaveBeenCalledWith(stagedIds.stagedId);
      expect(q('.pending-row__description')?.textContent).toContain('Long words');
      q<HTMLButtonElement>('.show-description')!.click();
      await settle();
      expect(q('.pending-row__description')).toBeNull();
    });

    it('shows the signed-out queue only once the list has loaded', async () => {
      const list = new Subject<StagedSubmissionDto[]>();
      service.list.mockReturnValue(list);
      roleStream.next(['Curator']);
      fixture = TestBed.createComponent(PendingSubmissionsComponent);
      fixture.detectChanges();
      expect(q('app-signed-out-queue')).toBeNull();
      list.next([]);
      list.complete();
      await settle();
      expect(q('app-signed-out-queue')).not.toBeNull();
    });
  });
});
