import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Component, PLATFORM_ID, input, provideZonelessChangeDetection } from '@angular/core';
import { EpisodesApiComponent } from '../episodes-api/episodes-api.component';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { HttpErrorResponse } from '@angular/common/http';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { BehaviorSubject, Subject, of, throwError } from 'rxjs';
import { AuthServiceWrapper } from '../auth-service-wrapper.class';
import { DISCOVERY_APPLY_POLL_WAIT, DiscoverySubmissionDetailComponent } from './discovery-submission-detail.component';
import { DiscoverySubmissionsService } from './discovery-submissions.service';
import { DiscoverySubmissionDetail } from './discovery-supervision.models';

const A = 'aaaaaaaa-0000-4000-8000-000000000001';
const B = 'aaaaaaaa-0000-4000-8000-000000000002';
const C = 'aaaaaaaa-0000-4000-8000-000000000003';

function result(id: string, name: string) {
  return {
    id, urls: {}, episodeName: name, showName: 'Show', episodeDescription: 'd', showDescription: undefined,
    released: '2026-10-01T10:00:00Z', duration: undefined, subjects: ['Scientology'],
    subjectMatches: [{ subject: 'Scientology', term: 'Hubbard', source: 'Title' }],
    youTubeViews: undefined, youTubeChannelMembers: undefined, containsSyntheticMedia: undefined, guests: undefined,
    imageUrl: undefined, enrichedTimeFromApple: false, enrichedUrlFromSpotify: false, matchingPodcasts: null,
    acceptProbability: 0.7, autoHidden: false, isFocused: undefined
  };
}

function detail(overrides: Partial<DiscoverySubmissionDetail> = {}): DiscoverySubmissionDetail {
  return {
    id: 's1', status: 'Pending', etag: 'e1', canReview: true, submitterSubject: 'ai-bot',
    submittedAt: new Date('2026-10-11T10:00:00Z'), submitterAcceptedResultIds: [A, B], itemComments: [],
    reports: [{ id: 'r1', discoveryBegan: new Date('2026-10-11T09:00:00Z'), state: 'PendingSupervisor', results: [result(A, 'One'), result(B, 'Two'), result(C, 'Three')] as never }],
    history: [{ at: new Date('2026-10-11T10:00:00Z'), action: 'Submitted', actorSubject: 'ai-bot' }],
    ...overrides
  };
}

/** Stands in for the real /episodes card list (its own behaviour is covered in episodes-api.component.spec.ts). */
@Component({ selector: 'app-episodes-api', template: '<div class="stub-episodes" [attr.data-ids]="ids()"></div>' })
class StubEpisodesApiComponent {
  readonly episodeIds = input<readonly string[] | undefined>(undefined);
  readonly embedded = input(false);
  readonly heading = input('');
  protected ids = () => JSON.stringify(this.episodeIds() ?? []);
}

describe('DiscoverySubmissionDetailComponent', () => {
  let fixture: ComponentFixture<DiscoverySubmissionDetailComponent>;
  let service: {
    get: ReturnType<typeof vi.fn>; saveReview: ReturnType<typeof vi.fn>; apply: ReturnType<typeof vi.fn>;
    retry: ReturnType<typeof vi.fn>; release: ReturnType<typeof vi.fn>; changeState: ReturnType<typeof vi.fn>;
    removeSubjectSuggestion?: ReturnType<typeof vi.fn>;
  };
  /** Poll wait: parked until a test releases it, so background polls stay inert. */
  let waiters: (() => void)[];
  let pollWait: ReturnType<typeof vi.fn<(ms: number) => Promise<void>>>;
  let dialogOpen: ReturnType<typeof vi.fn>;
  let roles: BehaviorSubject<string[]>;
  let snackOpen: ReturnType<typeof vi.fn>;
  let snackAction: Subject<void>;

  async function create(d: DiscoverySubmissionDetail) {
    service.get.mockReturnValue(of(d));
    fixture = TestBed.createComponent(DiscoverySubmissionDetailComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  const el = () => fixture.nativeElement as HTMLElement;
  const card = (id: string) => el().querySelector(`.review-item[data-result-id="${id}"]`) as HTMLElement;
  const button = (cls: string) => el().querySelector(`button.${cls}`) as HTMLButtonElement;

  beforeEach(async () => {
    service = {
      get: vi.fn(),
      saveReview: vi.fn().mockReturnValue(of({ submissionId: 's1', status: 'Pending', etag: 'e2' })),
      apply: vi.fn().mockReturnValue(of({ submissionId: 's1', status: 'Applied', itemOutcomes: [] })),
      retry: vi.fn().mockReturnValue(of({ submissionId: 's1', status: 'Applied' })),
      release: vi.fn().mockReturnValue(of({ submissionId: 's1', status: 'Released' })),
      changeState: vi.fn().mockReturnValue(of({ submissionId: 's1', status: 'Pending' })),
    };
    waiters = [];
    pollWait = vi.fn<(ms: number) => Promise<void>>(() => new Promise<void>(resolve => waiters.push(resolve)));
    roles = new BehaviorSubject<string[]>(['Supervisor']);
    snackAction = new Subject<void>();
    snackOpen = vi.fn().mockReturnValue({ onAction: () => snackAction });
    dialogOpen = vi.fn().mockReturnValue({ afterClosed: () => of({ result: true }) });
    await TestBed.configureTestingModule({
      imports: [DiscoverySubmissionDetailComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([]),
        provideHttpClient(),
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ id: 's1' }), data: {} } } },
        { provide: DiscoverySubmissionsService, useValue: service },
        { provide: AuthServiceWrapper, useValue: { roles } },
        { provide: MatDialog, useValue: { open: dialogOpen } },
        { provide: MatSnackBar, useValue: { open: snackOpen } },
        { provide: DISCOVERY_APPLY_POLL_WAIT, useFactory: () => (ms: number) => pollWait(ms) }
      ]
    })
      .overrideComponent(DiscoverySubmissionDetailComponent, {
        remove: { imports: [EpisodesApiComponent] },
        add: { imports: [StubEpisodesApiComponent] }
      })
      .compileComponents();
  });

  const showAll = () => {
    fixture.componentInstance['filter'].set('all');
    fixture.detectChanges();
  };

  it('opens on the submitter picks only, with the unpicked results one toggle away', async () => {
    await create(detail());
    expect(card(A).dataset['pick']).toBe('kept');
    expect(card(B).dataset['pick']).toBe('kept');
    expect(card(C)).toBeNull();
    expect(el().querySelector('.supervision-filter')?.textContent).toContain('Picks & changes (2)');
    expect(el().querySelector('.supervision-filter')?.textContent).toContain('All results (3)');
    showAll();
    expect(card(C).dataset['pick']).toBe('none');
    expect(card(A).querySelector('.mat-mdc-tooltip-trigger')).not.toBeNull();
  });

  it('keeps a deselected pick visible as removed in the picks view, so it can be re-selected', async () => {
    await create(detail());
    (card(A).querySelector('mat-card') as HTMLElement).click();
    fixture.detectChanges();
    expect(card(A).dataset['pick']).toBe('removed');
    expect(button('apply').textContent).toContain('Apply 1');
  });

  it('hides comment boxes until asked for, so the review grid stays uncluttered', async () => {
    await create(detail());
    expect(el().querySelector('textarea')).toBeNull();
    (card(A).querySelector('button.add-item-comment') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(card(A).querySelector('textarea')).not.toBeNull();
    expect(card(B).querySelector('textarea')).toBeNull();
  });

  it('keeps loaded comment fields mounted when cleared, so clearing does not collapse mid-edit', async () => {
    await create(detail({
      reportComment: 'Draft note',
      itemComments: [{ resultId: A, comment: 'Check guest' }]
    }));
    const reportArea = el().querySelector('.report-comment textarea') as HTMLTextAreaElement;
    const itemArea = card(A).querySelector('textarea') as HTMLTextAreaElement;
    expect(reportArea).not.toBeNull();
    expect(itemArea).not.toBeNull();
    expect(reportArea.value).toBe('Draft note');
    expect(itemArea.value).toBe('Check guest');

    reportArea.value = '';
    reportArea.dispatchEvent(new Event('input'));
    itemArea.value = '';
    itemArea.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    expect(el().querySelector('.report-comment textarea')).not.toBeNull();
    expect(card(A).querySelector('textarea')).not.toBeNull();
    expect(el().querySelector('button.add-report-comment')).toBeNull();

    button('save-draft').click();
    await fixture.whenStable();
    expect(service.saveReview).toHaveBeenCalledWith('s1', {
      etag: 'e1',
      reportComment: '',
      itemComments: [],
      acceptedResultIds: [A, B]
    });
  });


  it('lets the supervisor add a missed result and remove a wrong one, then apply the reworked set with comments', async () => {
    await create(detail());
    showAll();
    (card(C).querySelector('mat-card') as HTMLElement).click();
    (card(A).querySelector('mat-card') as HTMLElement).click();
    fixture.detectChanges();
    expect(card(C).dataset['pick']).toBe('added');
    expect(card(A).dataset['pick']).toBe('removed');
    expect(el().textContent).toContain('+1 added');
    expect(el().textContent).toContain('−1 removed');

    (card(C).querySelector('button.add-item-comment') as HTMLButtonElement).click();
    (el().querySelector('button.add-report-comment') as HTMLButtonElement).click();
    fixture.detectChanges();
    const itemComment = card(C).querySelector('textarea') as HTMLTextAreaElement;
    itemComment.value = 'AI missed this guest';
    itemComment.dispatchEvent(new Event('input'));
    const reportComment = el().querySelector('.report-comment textarea') as HTMLTextAreaElement;
    reportComment.value = 'Good run overall';
    reportComment.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    button('apply').click();
    await fixture.whenStable();

    expect(service.saveReview).toHaveBeenCalledWith('s1', {
      etag: 'e1',
      reportComment: 'Good run overall',
      itemComments: [{ resultId: C, comment: 'AI missed this guest' }],
      acceptedResultIds: [B, C]
    });
    expect(service.apply).toHaveBeenCalledWith('s1', 'e2', [B, C]);
  });

  it('is read-only for the submitter and shows supervisor comments and failure reasons', async () => {
    await create(detail({
      canReview: false, status: 'PartiallyApplied', supervisorAcceptedResultIds: [B, C], reportComment: 'Missed one',
      itemComments: [{ resultId: C, comment: 'look for guest names' }],
      itemOutcomes: [
        { resultId: B, state: 'Succeeded', attempts: 1, message: 'CreatedEpisode' },
        { resultId: C, state: 'Failed', attempts: 1, message: 'Error', error: 'TimeoutException: Spotify' }
      ]
    }));
    expect(button('apply')).toBeNull();
    expect(el().querySelector('textarea')).toBeNull();
    expect(el().textContent).toContain('Missed one');
    expect(card(C).textContent).toContain('look for guest names');
    expect(card(C).textContent).toContain('TimeoutException: Spotify');
    (card(B).querySelector('mat-card') as HTMLElement).click();
    fixture.detectChanges();
    expect(card(B).dataset['pick']).toBe('kept');
  });

  it('retries failed items, abandoning ticked ones', async () => {
    await create(detail({
      status: 'PartiallyApplied', supervisorAcceptedResultIds: [B, C],
      itemOutcomes: [
        { resultId: B, state: 'Failed', attempts: 1, error: 'x' },
        { resultId: C, state: 'Failed', attempts: 2, error: 'y' }
      ]
    }));
    expect(button('release')).toBeNull();
    const checkbox = el().querySelector('.retry-panel input[type=checkbox]') as HTMLInputElement;
    checkbox.click();
    fixture.detectChanges();
    button('retry').click();
    await fixture.whenStable();
    expect(service.retry).toHaveBeenCalledWith('s1', 'e1', [B]);
  });

  it('shows Applying as in progress with every supervisor action unavailable', async () => {
    await create(detail({ status: 'Applying', inProgressOperation: 'Retry', inProgressSince: new Date('2026-10-11T10:00:00Z') }));
    expect(el().querySelector('.in-progress')?.textContent).toContain('Retrying failed items');
    for (const cls of ['apply', 'save-draft', 'retry', 'release', 'change-state']) {
      expect(button(cls)).toBeNull();
    }
    expect(el().querySelector('textarea')).toBeNull();
    expect(el().querySelector('.in-progress-admin-note')).toBeNull();
  });

  it('does not point admins at Change state while a recent apply runs in the background', async () => {
    roles.next(['Admin']);
    await create(detail({ status: 'Applying', inProgressOperation: 'Apply', inProgressSince: new Date() }));
    expect(el().querySelector('.in-progress-panel')?.textContent).toContain('you can leave this page and come back');
    expect(el().textContent).not.toContain('Change state');
    expect(button('change-state')).toBeNull();
    expect(el().querySelector('.in-progress-slow')).toBeNull();
  });

  it('says a long-running apply is slow and only then offers admins Change state', async () => {
    roles.next(['Admin']);
    await create(detail({ status: 'Applying', inProgressOperation: 'Apply', inProgressSince: new Date(Date.now() - 20 * 60_000) }));
    expect(el().querySelector('.in-progress-slow')?.textContent).toContain('taking longer than usual');
    expect(button('change-state')).not.toBeNull();
  });

  describe('queued apply (RPP #1415)', () => {
    const E1 = 'eeeeeeee-0000-4000-8000-000000000001';
    const applying = () => detail({ status: 'Applying', inProgressOperation: 'Apply', inProgressSince: new Date(), etag: 'e2' });
    const applied = () => detail({
      status: 'Applied', etag: 'e3',
      itemOutcomes: [{ resultId: A, state: 'Succeeded', attempts: 1, episodeId: E1, message: 'CreatedEpisode' }]
    });
    /** Lets the background poll take `reads` steps. */
    async function flush() {
      for (let i = 0; i < 5; i++) {
        await fixture.whenStable();
        await new Promise(r => setTimeout(r, 0));
      }
    }
    async function pollSteps(reads: number) {
      for (let i = 0; i < reads; i++) {
        await flush();
        waiters.shift()?.();
      }
      await flush();
      fixture.detectChanges();
    }

    beforeEach(() => roles.next(['Supervisor', 'Curator']));

    it('treats 202 Applying as queued, shows the still-applying state and polls to the outcome', async () => {
      service.apply.mockReturnValue(of({ submissionId: 's1', status: 'Applying', etag: 'e2' }));
      await create(detail());
      service.get.mockReturnValue(of(applying()));
      button('apply').click();
      await fixture.whenStable();
      fixture.detectChanges();

      expect(snackOpen).toHaveBeenCalledWith(expect.stringContaining('Applying in the background'), 'Ok', expect.anything());
      expect(el().querySelector('.in-progress-panel')?.textContent).toContain('This page updates when it finishes');
      expect(el().querySelector('.in-progress-bar')).not.toBeNull();
      expect(el().querySelector('.supervision-error')).toBeNull();

      service.get.mockReturnValueOnce(of(applying())).mockReturnValue(of(applied()));
      await pollSteps(2);

      expect(el().querySelector('.in-progress-panel')).toBeNull();
      expect(snackOpen).toHaveBeenCalledWith('Applied', 'Review', expect.anything());
      expect(el().querySelector('.submission-episodes')?.textContent).toContain('Episodes from this submission');
    });

    it('never shows a raw network error when the apply request drops; it re-reads and polls', async () => {
      service.apply.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 0, statusText: 'Unknown Error' })));
      await create(detail());
      service.get.mockReturnValue(of(applying()));
      button('apply').click();
      await fixture.whenStable();
      fixture.detectChanges();

      expect(el().querySelector('.supervision-error')).toBeNull();
      expect(el().textContent).not.toMatch(/network error/i);
      expect(el().querySelector('.in-progress-panel')).not.toBeNull();
      expect(pollWait).toHaveBeenCalled();
    });

    it('explains a dropped request that never reached the server, keeping unsaved edits', async () => {
      service.apply.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 504 })));
      service.saveReview.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 0 })));
      await create(detail());
      (card(A).querySelector('mat-card') as HTMLElement).click();
      fixture.detectChanges();
      button('apply').click();
      await fixture.whenStable();
      fixture.detectChanges();

      expect(el().querySelector('.supervision-error')?.textContent).toContain('connection dropped');
      expect(card(A).dataset['pick']).toBe('removed');
    });

    it('keeps polling through dropped reads when the page opens while applying', async () => {
      await create(applying());
      expect(pollWait).toHaveBeenCalledTimes(1);
      service.get.mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: 0 }))).mockReturnValue(of(applied()));
      await pollSteps(2);

      expect(el().querySelector('.in-progress-panel')).toBeNull();
      expect(el().querySelector('.supervision-error')).toBeNull();
      expect(fixture.componentInstance['detail']()?.status).toBe('Applied');
    });

    it('clears a 409 while another tab is already applying, showing the in-progress state instead', async () => {
      service.apply.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 409, error: { message: 'Already applying.' } })));
      await create(detail());
      service.get.mockReturnValue(of(applying()));
      button('apply').click();
      await fixture.whenStable();
      fixture.detectChanges();

      expect(el().querySelector('.supervision-error')).toBeNull();
      expect(el().querySelector('.in-progress-panel')).not.toBeNull();
    });

    it('lists each created / updated episode with its own edit link as a visual check, with no Mark reviewed', async () => {
      await create(applied());
      const links = [...el().querySelectorAll('a.submission-episodes__edit')] as HTMLAnchorElement[];
      expect(links.map(a => a.textContent?.trim())).toEqual(['One']);
      expect(decodeURIComponent(links[0].getAttribute('href') ?? '')).toContain(JSON.stringify([E1]));
      const panel = el().querySelector('.submission-episodes')?.textContent ?? '';
      expect(panel).toContain('Created');
      expect(panel).toContain('Episodes from this submission');
      expect(panel).toContain('Check guests and subjects if needed.');
      expect(panel).not.toMatch(/mark .*reviewed/i);
      expect(button('mark-reviewed')).toBeNull();
    });

    it('shows the episode list read-only to the submitter', async () => {
      roles.next(['SupervisedCurator']);
      await create({ ...applied(), canReview: false });
      expect(el().querySelector('.submission-episodes')).not.toBeNull();
      expect(el().querySelector('a.submission-episodes__edit')).toBeNull();
      expect(button('mark-reviewed')).toBeNull();
    });
  });

  it('lets an admin change state after confirming, then reloads', async () => {
    roles.next(['Admin']);
    await create(detail({ status: 'Applying', inProgressOperation: 'Apply', inProgressSince: new Date('2026-10-11T10:00:00Z') }));
    const component = fixture.componentInstance as unknown as { newStatus: { set(v: string): void } };
    expect(button('change-state').disabled).toBe(true);
    component.newStatus.set('Pending');
    const reason = el().querySelector('input.state-reason') as HTMLInputElement;
    reason.value = 'Apply crashed';
    reason.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    const loads = service.get.mock.calls.length;
    button('change-state').click();
    await fixture.whenStable();
    expect(dialogOpen).toHaveBeenCalled();
    expect(service.changeState).toHaveBeenCalledWith('s1', 'Pending', 'e1', 'Apply crashed');
    expect(service.get.mock.calls.length).toBe(loads + 1);
  });

  it('does not change state when the admin cancels the confirmation', async () => {
    roles.next(['Admin']);
    dialogOpen.mockReturnValue({ afterClosed: () => of({ result: false }) });
    await create(detail({ status: 'Applied' }));
    (fixture.componentInstance as unknown as { newStatus: { set(v: string): void } }).newStatus.set('Released');
    fixture.detectChanges();
    button('change-state').click();
    await fixture.whenStable();
    expect(service.changeState).not.toHaveBeenCalled();
  });

  it('hides Change state from non-admins and shows StateChanged history', async () => {
    await create(detail({ history: [
      { at: new Date('2026-10-11T10:00:00Z'), action: 'StateChanged', actorSubject: 'jon', fromStatus: 'Applying', toStatus: 'Pending', reason: 'crashed' }
    ] }));
    expect(button('change-state')).toBeNull();
    expect(el().querySelector('.history')?.textContent).toContain('State changed Applying → Pending: crashed');
  });

  it('releases the lock with a reason', async () => {
    await create(detail());
    const reason = el().querySelector('.release-panel input') as HTMLInputElement;
    reason.value = 'Wrong batch';
    reason.dispatchEvent(new Event('input'));
    button('release').click();
    await fixture.whenStable();
    expect(service.release).toHaveBeenCalledWith('s1', 'e1', 'Wrong batch');
  });

  it('keeps unsaved edits and explains a conflict when apply fails', async () => {
    await create(detail());
    service.apply.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 409, error: { message: 'Report changed' } })));
    showAll();
    (card(C).querySelector('mat-card') as HTMLElement).click();
    fixture.detectChanges();
    button('apply').click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(el().querySelector('[role=alert]')?.textContent).toContain('Report changed');
    expect(card(C).dataset['pick']).toBe('added');
  });

  describe('reviewing ingested episodes', () => {
    const E1 = 'eeeeeeee-0000-4000-8000-000000000001';
    const E2 = 'eeeeeeee-0000-4000-8000-000000000002';
    const reviewLink = () => el().querySelector('a.review-ingested') as HTMLAnchorElement | null;

    beforeEach(() => roles.next(['Supervisor', 'Curator']));

    it('offers a Review action after Apply that opens the ingested episodes for editing', async () => {
      service.apply.mockReturnValue(of({
        submissionId: 's1', status: 'PartiallyApplied', itemOutcomes: [
          { resultId: A, state: 'Succeeded', attempts: 1, episodeId: E1 },
          { resultId: B, state: 'Failed', attempts: 1, error: 'x' },
          { resultId: C, state: 'Succeeded', attempts: 1, episodeId: E2 }
        ]
      }));
      await create(detail());
      const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
      button('apply').click();
      await fixture.whenStable();
      expect(snackOpen).toHaveBeenCalledWith(expect.stringContaining('1 item(s) failed'), 'Review', expect.anything());
      expect(navigate).not.toHaveBeenCalled();
      snackAction.next();
      expect(navigate).toHaveBeenCalledWith(['/episodes', JSON.stringify([E1, E2])]);
    });

    it('says Applied with a Review action when everything succeeded', async () => {
      service.apply.mockReturnValue(of({ submissionId: 's1', status: 'Applied', itemOutcomes: [{ resultId: A, state: 'Succeeded', attempts: 1, episodeId: E1 }] }));
      await create(detail());
      button('apply').click();
      await fixture.whenStable();
      expect(snackOpen).toHaveBeenCalledWith('Applied', 'Review', expect.anything());
    });

    it('offers only Ok when nothing was ingested', async () => {
      service.apply.mockReturnValue(of({ submissionId: 's1', status: 'ApplyFailed', itemOutcomes: [{ resultId: A, state: 'Failed', attempts: 1, error: 'x' }] }));
      await create(detail());
      button('apply').click();
      await fixture.whenStable();
      expect(snackOpen).toHaveBeenCalledWith(expect.any(String), 'Ok', expect.anything());
    });

    it('offers a Review action after Retry too', async () => {
      service.retry.mockReturnValue(of({ submissionId: 's1', status: 'Applied', itemOutcomes: [{ resultId: B, state: 'Succeeded', attempts: 2, episodeId: E2 }] }));
      await create(detail({ status: 'PartiallyApplied', supervisorAcceptedResultIds: [B], itemOutcomes: [{ resultId: B, state: 'Failed', attempts: 1, error: 'x' }] }));
      const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
      button('retry').click();
      await fixture.whenStable();
      expect(snackOpen).toHaveBeenCalledWith('Retry: Applied', 'Review', expect.anything());
      snackAction.next();
      expect(navigate).toHaveBeenCalledWith(['/episodes', JSON.stringify([E2])]);
    });

    it('shows a lasting Review link on an applied submission', async () => {
      await create(detail({
        status: 'PartiallyApplied', itemOutcomes: [
          { resultId: A, state: 'Succeeded', attempts: 1, episodeId: E1 },
          { resultId: B, state: 'Succeeded', attempts: 1, episodeId: E2 },
          { resultId: C, state: 'Failed', attempts: 1, error: 'x' }
        ]
      }));
      expect(reviewLink()?.textContent).toContain('Review 2 ingested episodes');
      expect(decodeURIComponent(reviewLink()!.getAttribute('href')!)).toBe(`/episodes/${JSON.stringify([E1, E2])}`);
    });

    it('hides the Review link when nothing succeeded or the submission is not applied', async () => {
      await create(detail({ status: 'ApplyFailed', itemOutcomes: [{ resultId: A, state: 'Failed', attempts: 1, error: 'x' }] }));
      expect(reviewLink()).toBeNull();
      await create(detail({ status: 'Pending', itemOutcomes: [{ resultId: A, state: 'Succeeded', attempts: 1, episodeId: E1 }] }));
      expect(reviewLink()).toBeNull();
    });
  });

  describe('reviewing ingested episodes without the Curator role', () => {
    const E1 = 'eeeeeeee-0000-4000-8000-000000000001';

    it('gives a non-curator supervisor plain Ok after Apply (episodes page is Curator-only)', async () => {
      roles.next(['Supervisor']);
      service.apply.mockReturnValue(of({ submissionId: 's1', status: 'Applied', itemOutcomes: [{ resultId: A, state: 'Succeeded', attempts: 1, episodeId: E1 }] }));
      await create(detail());
      button('apply').click();
      await fixture.whenStable();
      expect(snackOpen).toHaveBeenCalledWith('Applied', 'Ok', expect.anything());
    });

    it('gives a non-curator admin plain Ok after Retry', async () => {
      roles.next(['Admin']);
      service.retry.mockReturnValue(of({ submissionId: 's1', status: 'Applied', itemOutcomes: [{ resultId: B, state: 'Succeeded', attempts: 2, episodeId: E1 }] }));
      await create(detail({ status: 'PartiallyApplied', supervisorAcceptedResultIds: [B], itemOutcomes: [{ resultId: B, state: 'Failed', attempts: 1, error: 'x' }] }));
      button('retry').click();
      await fixture.whenStable();
      expect(snackOpen).toHaveBeenCalledWith('Retry: Applied', 'Ok', expect.anything());
    });

    it('hides the lasting Review link from non-curators', async () => {
      roles.next(['Supervisor']);
      await create(detail({ status: 'Applied', itemOutcomes: [{ resultId: A, state: 'Succeeded', attempts: 1, episodeId: E1 }] }));
      expect(el().querySelector('a.review-ingested')).toBeNull();
    });
  });

  describe('redesigned layout', () => {
    it('shows friendly subject labels with the raw id only as a tooltip', async () => {
      await create(detail({ status: 'Applied', supervisorSubject: 'google-oauth2|117468924423760161962', appliedAt: new Date('2026-10-12T21:58:00Z') }));
      const meta = el().querySelector('.submission-header__meta') as HTMLElement;
      expect(meta.textContent).not.toContain('google-oauth2|');
      expect(meta.textContent).toContain('Google user …1962');
      expect(meta.querySelector('.who[title="google-oauth2|117468924423760161962"]')).not.toBeNull();
    });

    it('names the submitter by the display name set for them, keeping the id as a tooltip (website#977)', async () => {
      await create(detail({ submitterSubject: 'google-oauth2|117468924423760161962', submitterDisplayName: 'Sam' }));
      const who = el().querySelector('.submission-header__meta .who') as HTMLElement;
      expect(who.textContent).toBe('Sam');
      expect(who.title).toBe('google-oauth2|117468924423760161962');
    });

    it('hides zero-count pills', async () => {
      await create(detail());
      const pills = Array.from(el().querySelectorAll('.pick-legend')).map(p => p.getAttribute('data-pick'));
      expect(pills).toEqual(['kept', 'final']);
    });

    it('shows one compact chip per card and none for unpicked results', async () => {
      await create(detail({
        status: 'PartiallyApplied', supervisorAcceptedResultIds: [A, C],
        itemOutcomes: [
          { resultId: A, state: 'Succeeded', attempts: 1, episodeId: 'e1', message: 'CreatedEpisode' },
          { resultId: C, state: 'Failed', attempts: 1, error: 'Timeout' }
        ]
      }));
      fixture.componentInstance['filter'].set('all');
      fixture.detectChanges();
      const chip = (id: string) => card(id).querySelector('.review-item__chip')?.textContent?.trim();
      expect(chip(A)).toBe('Kept · Created');
      expect(chip(B)).toBe('Removed');
      expect(chip(C)).toBe('Failed: Timeout');
      expect(card(A).querySelectorAll('.review-item__chip').length).toBe(1);
    });

    it('puts the Review button in the header and admin Change state in a collapsed panel after the results', async () => {
      roles.next(['Admin', 'Curator']);
      await create(detail({ status: 'Applied', itemOutcomes: [{ resultId: A, state: 'Succeeded', attempts: 1, episodeId: 'e1' }] }));
      expect(el().querySelector('.submission-header a.review-ingested')).not.toBeNull();
      const panel = el().querySelector('mat-expansion-panel.state-panel') as HTMLElement;
      expect(panel).not.toBeNull();
      expect(panel.classList.contains('mat-expanded')).toBe(false);
      const grid = el().querySelector('.curator-card-grid') as HTMLElement;
      expect(grid.compareDocumentPosition(panel) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });
  });

  describe('inline episode editing', () => {
    const E1 = 'eeeeeeee-0000-4000-8000-000000000011';
    const E2 = 'eeeeeeee-0000-4000-8000-000000000012';
    const applied = () => detail({
      status: 'PartiallyApplied', itemOutcomes: [
        { resultId: A, state: 'Succeeded', attempts: 1, episodeId: E1 },
        { resultId: B, state: 'Failed', attempts: 1, error: 'x' },
        { resultId: C, state: 'Succeeded', attempts: 1, episodeId: E2 }
      ]
    });
    const embedded = () => el().querySelector('.ingested-episodes app-episodes-api');

    it('embeds the /episodes card list for the succeeded episodes, for curators', async () => {
      roles.next(['Curator', 'Supervisor']);
      await create(applied());
      expect(embedded()).not.toBeNull();
      expect(JSON.parse(el().querySelector('.stub-episodes')!.getAttribute('data-ids')!)).toEqual([E1, E2]);
      expect(el().querySelector('a.review-ingested')).not.toBeNull();
    });

    it('does not embed episode editing for non-curators', async () => {
      roles.next(['Supervisor']);
      await create(applied());
      expect(embedded()).toBeNull();
    });

    it('does not embed anything before apply', async () => {
      roles.next(['Curator', 'Supervisor']);
      await create(detail());
      expect(embedded()).toBeNull();
    });
  });

  describe('language and identity gates on apply/retry', () => {
    const languageHold = {
      discoveryItemId: A,
      code: 'is',
      name: 'Icelandic',
      signals: [{ field: 'episodeTitle', label: 'Episode title', excerpt: 'ekki', reason: 'Matched Icelandic words: ekki' }]
    };
    const identityHold = {
      discoveryItemId: B,
      target: 'Film',
      query: 'Synthetic Title',
      candidates: [
        { key: 'tmdb:11', title: 'Synthetic Title', year: 2020, kind: 'Film', source: 'tmdb', tmdbId: 11 }
      ]
    };

    it('re-posts apply with language decisions and filtered accepted ids after continue', async () => {
      service.apply
        .mockReturnValueOnce(of({
          submissionId: 's1', status: 'Pending', etag: 'e-lang',
          outcome: { message: 'LanguageDecisionRequired', errorsOccurred: false, results: [], languageDecisionsRequired: [languageHold] }
        }))
        .mockReturnValueOnce(of({ submissionId: 's1', status: 'Applied', itemOutcomes: [] }));
      dialogOpen.mockReturnValue({ afterClosed: () => of('continue') });
      await create(detail());
      button('apply').click();
      await fixture.whenStable();
      expect(dialogOpen).toHaveBeenCalled();
      expect(service.apply).toHaveBeenNthCalledWith(2, 's1', 'e-lang', [B, A], {
        languageDecisions: { [A]: 'continue' }
      });
    });

    it('drops cancelled language ids from apply and does not re-post when nothing remains', async () => {
      service.apply.mockReturnValueOnce(of({
        submissionId: 's1', status: 'Pending', etag: 'e-lang',
        outcome: {
          message: 'LanguageDecisionRequired', errorsOccurred: false, results: [],
          languageDecisionsRequired: [
            languageHold,
            { ...languageHold, discoveryItemId: B }
          ]
        }
      }));
      dialogOpen.mockReturnValue({ afterClosed: () => of('cancel') });
      await create(detail({ submitterAcceptedResultIds: [A, B] }));
      button('apply').click();
      await fixture.whenStable();
      expect(service.apply).toHaveBeenCalledTimes(1);
      expect(snackOpen).toHaveBeenCalledWith('Nothing was created', 'Ok', expect.anything());
    });

    it('re-posts apply with identity decisions after select', async () => {
      service.apply
        .mockReturnValueOnce(of({
          submissionId: 's1', status: 'Pending', etag: 'e-id',
          outcome: { message: 'IdentityDecisionRequired', errorsOccurred: false, results: [], identityDecisionsRequired: [identityHold] }
        }))
        .mockReturnValueOnce(of({ submissionId: 's1', status: 'Applied', itemOutcomes: [] }));
      dialogOpen.mockReturnValue({ afterClosed: () => of({ decision: 'select', key: 'tmdb:11' }) });
      await create(detail());
      button('apply').click();
      await fixture.whenStable();
      expect(service.apply).toHaveBeenNthCalledWith(2, 's1', 'e-id', [A, B], {
        identityDecisions: { [B]: 'select' },
        selectedIdentityKeys: { [B]: 'tmdb:11' }
      });
    });

    it('does not re-post apply when every identity prompt is cancelled', async () => {
      service.apply.mockReturnValueOnce(of({
        submissionId: 's1', status: 'Pending', etag: 'e-id',
        outcome: { message: 'IdentityDecisionRequired', errorsOccurred: false, results: [], identityDecisionsRequired: [identityHold] }
      }));
      dialogOpen.mockReturnValue({ afterClosed: () => of({ decision: 'cancel' }) });
      await create(detail({ submitterAcceptedResultIds: [B] }));
      button('apply').click();
      await fixture.whenStable();
      expect(service.apply).toHaveBeenCalledTimes(1);
      expect(snackOpen).toHaveBeenCalledWith('Nothing was created', 'Ok', expect.anything());
    });

    it('re-posts retry with identity decisions and abandons cancelled ids', async () => {
      service.retry
        .mockReturnValueOnce(of({
          submissionId: 's1', status: 'PartiallyApplied', etag: 'e-retry',
          outcome: {
            message: 'IdentityDecisionRequired', errorsOccurred: false, results: [],
            identityDecisionsRequired: [
              identityHold,
              { ...identityHold, discoveryItemId: C }
            ]
          }
        }))
        .mockReturnValueOnce(of({ submissionId: 's1', status: 'Applied', itemOutcomes: [] }));
      let identityCalls = 0;
      dialogOpen.mockImplementation(() => {
        identityCalls += 1;
        return {
          afterClosed: () => of(
            identityCalls === 1
              ? { decision: 'select', key: 'tmdb:11' }
              : { decision: 'cancel' })
        };
      });
      await create(detail({
        status: 'PartiallyApplied', supervisorAcceptedResultIds: [B, C],
        itemOutcomes: [
          { resultId: B, state: 'Failed', attempts: 1, error: 'x' },
          { resultId: C, state: 'Failed', attempts: 1, error: 'y' }
        ]
      }));
      button('retry').click();
      await fixture.whenStable();
      expect(service.retry).toHaveBeenNthCalledWith(2, 's1', 'e-retry', [C], {
        identityDecisions: { [B]: 'select' },
        selectedIdentityKeys: { [B]: 'tmdb:11' }
      });
    });

    it('re-posts retry with the selected kind key when a kind is selected and every identity prompt is cancelled', async () => {
      const kindKey = `catalogue:film:${B}`;
      const kindHold = {
        discoveryItemId: B,
        target: 'Film',
        query: 'Synthetic Title',
        candidates: [
          { key: kindKey, title: 'Synthetic Title', year: 2020, kind: 'Film', source: 'catalogue' }
        ]
      };
      service.retry
        .mockReturnValueOnce(of({
          submissionId: 's1', status: 'PartiallyApplied', etag: 'e-kind',
          outcome: {
            message: 'KindDecisionRequired', errorsOccurred: false, results: [],
            kindDecisionsRequired: [kindHold]
          }
        }))
        .mockReturnValueOnce(of({
          submissionId: 's1', status: 'PartiallyApplied', etag: 'e-id',
          outcome: {
            message: 'IdentityDecisionRequired', errorsOccurred: false, results: [],
            identityDecisionsRequired: [{ ...identityHold, discoveryItemId: C }]
          }
        }))
        .mockReturnValueOnce(of({ submissionId: 's1', status: 'Applied', itemOutcomes: [] }));
      let promptCalls = 0;
      dialogOpen.mockImplementation(() => {
        promptCalls += 1;
        return {
          afterClosed: () => of(
            promptCalls === 1
              ? { decision: 'select', key: kindKey }
              : { decision: 'cancel' })
        };
      });
      await create(detail({
        status: 'PartiallyApplied', supervisorAcceptedResultIds: [B, C],
        itemOutcomes: [
          { resultId: B, state: 'Failed', attempts: 1, error: 'x' },
          { resultId: C, state: 'Failed', attempts: 1, error: 'y' }
        ]
      }));
      button('retry').click();
      await fixture.whenStable();
      expect(service.retry).toHaveBeenCalledTimes(3);
      expect(service.retry).toHaveBeenNthCalledWith(3, 's1', 'e-id', [C], {
        kindDecisions: { [B]: 'select' },
        selectedKindKeys: { [B]: kindKey }
      });
      expect(snackOpen).toHaveBeenCalledWith('Retry: Applied', 'Ok', expect.anything());
    });

    it('abandons cancelled ids on retry cancel-all without creating', async () => {
      service.retry
        .mockReturnValueOnce(of({
          submissionId: 's1', status: 'PartiallyApplied', etag: 'e-lang',
          outcome: { message: 'LanguageDecisionRequired', errorsOccurred: false, results: [], languageDecisionsRequired: [languageHold] }
        }))
        .mockReturnValueOnce(of({ submissionId: 's1', status: 'Applied', itemOutcomes: [] }));
      dialogOpen.mockReturnValue({ afterClosed: () => of('cancel') });
      await create(detail({
        status: 'PartiallyApplied', supervisorAcceptedResultIds: [A],
        itemOutcomes: [{ resultId: A, state: 'Failed', attempts: 1, error: 'x' }]
      }));
      button('retry').click();
      await fixture.whenStable();
      expect(service.retry).toHaveBeenCalledTimes(2);
      expect(service.retry).toHaveBeenNthCalledWith(2, 's1', 'e-lang', [A]);
      expect(snackOpen).toHaveBeenCalledWith('Nothing was created', 'Ok', expect.anything());
    });
  });

  describe('advisory subject suggestions (RPP #1984)', () => {
    const SUG = 'bbbbbbbb-0000-4000-8000-000000000001';
    const suggestion = { id: SUG, subject: 'Flat Earth', reason: 'The show is about it.', matchedTerms: ['flat earth', 'globe'] };

    function withSuggestion(overrides: Partial<DiscoverySubmissionDetail> = {}, subjects: string[] = ['Scientology']) {
      const d = detail(overrides);
      const first = d.reports[0].results[0] as unknown as Record<string, unknown>;
      first['subjects'] = subjects;
      first['subjectMatches'] = subjects.length ? first['subjectMatches'] : [];
      first['subjectSuggestions'] = [suggestion];
      return d;
    }

    const chip = () => card(A).querySelector('.suggestion__chip') as HTMLButtonElement;
    const removeBtn = () => card(A).querySelector('.suggestion__remove') as HTMLButtonElement | null;

    it('shows the suggestion even when the result has no subjects, and keeps it out of the real subject list', async () => {
      await create(withSuggestion({}, []));
      expect(card(A).querySelector('.curator-card__subjects')).toBeNull();
      expect(chip().textContent).toContain('Flat Earth');
      expect(card(A).querySelector('app-subjects')).toBeNull();
    });

    it('puts the reason and matched terms on the tooltip, and expands them on tap for touch', async () => {
      await create(withSuggestion());
      const tooltip = (await import('@angular/material/tooltip')).MatTooltip;
      const message = (fixture.debugElement.query(x => x.nativeElement === chip()).injector.get(tooltip)).message;
      expect(message).toBe('The show is about it. Matched: flat earth, globe');
      expect(chip().getAttribute('aria-expanded')).toBe('false');
      chip().click();
      fixture.detectChanges();
      expect(chip().getAttribute('aria-expanded')).toBe('true');
      expect(card(A).querySelector('.suggestion__reason')?.textContent).toContain('The show is about it.');
      expect(card(A).querySelector('.suggestion__terms')?.textContent).toContain('flat earth, globe');
    });

    it('offers remove only on a reviewable submission the user can review', async () => {
      await create(withSuggestion({ canReview: false }));
      expect(removeBtn()).toBeNull();
    });

    it('offers no remove once the submission is no longer Pending', async () => {
      await create(withSuggestion({ status: 'Applied' }));
      expect(chip()).not.toBeNull();
      expect(removeBtn()).toBeNull();
    });

    it('removes with a command, then re-GETs and binds the read model, keeping unsaved picks', async () => {
      await create(withSuggestion());
      (card(B).querySelector('mat-card') as HTMLElement).click();
      fixture.detectChanges();
      expect(button('apply').textContent).toContain('Apply 1');
      const after = detail({ etag: 'e9', history: [...detail().history, { at: new Date('2026-10-11T11:00:00Z'), action: 'SubjectSuggestionRemoved', actorSubject: 'sup' }] });
      service.removeSubjectSuggestion = vi.fn().mockReturnValue(of(undefined));
      service.get.mockReturnValue(of(after));

      removeBtn()!.click();
      await fixture.whenStable();
      fixture.detectChanges();

      expect(service.removeSubjectSuggestion).toHaveBeenCalledWith('s1', SUG);
      expect(service.get).toHaveBeenCalledTimes(2);
      expect(card(A).querySelector('.suggestion__chip')).toBeNull();
      expect(button('apply').textContent).toContain('Apply 1');
      expect(el().textContent).toContain('Subject suggestion removed');
    });

    it('shows a clear message on 409 and still refreshes', async () => {
      await create(withSuggestion());
      service.removeSubjectSuggestion = vi.fn().mockReturnValue(throwError(() => new HttpErrorResponse({ status: 409, error: {} })));

      removeBtn()!.click();
      await fixture.whenStable();
      fixture.detectChanges();

      expect(el().querySelector('.supervision-error')?.textContent).toContain('can no longer be changed');
      expect(service.get).toHaveBeenCalledTimes(2);
      expect(chip()).not.toBeNull();
    });
  });

  describe('removing a suggestion after someone else saved a review (website #842)', () => {
    const SUG = 'cccccccc-0000-4000-8000-000000000001';

    async function removeWhileAnotherSaved(edit: boolean) {
      const before = detail();
      (before.reports[0].results[0] as unknown as Record<string, unknown>)['subjectSuggestions'] =
        [{ id: SUG, subject: 'Flat Earth', reason: 'About it.', matchedTerms: [] }];
      await create(before);
      if (edit) {
        (card(B).querySelector('mat-card') as HTMLElement).click();
        fixture.detectChanges();
      }
      service.removeSubjectSuggestion = vi.fn().mockReturnValue(of(undefined));
      service.get.mockReturnValue(of(detail({ etag: 'e9', supervisorAcceptedResultIds: [C] })));
      (card(A).querySelector('.suggestion__remove') as HTMLButtonElement).click();
      await fixture.whenStable();
      fixture.detectChanges();
    }

    async function save() {
      button('save-draft').click();
      await fixture.whenStable();
      return service.saveReview.mock.calls[0][1];
    }

    it('with no unsaved edits binds the new accepted set', async () => {
      await removeWhileAnotherSaved(false);

      expect(button('apply').textContent).toContain('Apply 1');
      expect(el().querySelector('.supervision-error')).toBeNull();
    });

    it('with unsaved edits keeps them and the old etag, and asks for a reload', async () => {
      await removeWhileAnotherSaved(true);

      expect(el().querySelector('.supervision-error')?.textContent).toContain('Someone else saved this review');
      const sent = await save();
      expect(sent.etag).toBe('e1');
      expect(sent.acceptedResultIds).toEqual([A]);
    });
  });

  describe("the submitter's notes (website #900, RPP #2215)", () => {
    const notes = () => ({
      resultId: A, confidence: 'borderline', note: 'Maybe not about this', languageCode: 'es', languageNote: 'Spoken Spanish',
      nonCanonicalSubjects: ['Wellness cults'], suggestedSearchTerms: ['retreat', 'guru'],
      flaggedWrongSubjects: [{ subject: 'Scientology', reason: 'only mentioned' }, { subject: 'NXIVM' }]
    });
    const withNotes = () => detail({
      submissionNote: 'Checked the first two closely',
      reports: [{
        id: 'r1', discoveryBegan: new Date('2026-10-11T09:00:00Z'), state: 'PendingSupervisor',
        results: [
          { ...result(A, 'One'), submitter: notes(), matchingPodcasts: [{ name: 'Show', visible: true, visibleEpisodes: 1, language: 'fr' }] },
          result(B, 'Two')
        ] as never
      }]
    });
    const block = (id: string) => card(id).querySelector('.submitter-notes') as HTMLElement | null;

    it('shows the submission note and each note of a result as its own element, apart from supervisor comments', async () => {
      await create(withNotes());
      expect(el().querySelector('.submission-note')?.textContent).toContain("Submitter's note: Checked the first two closely");
      const own = block(A)!;
      expect(own.querySelector('.submitter-notes__confidence')?.textContent?.trim()).toBe('Borderline');
      expect(own.querySelector('.submitter-notes__note')?.textContent).toBe('Maybe not about this');
      expect(own.querySelector('.submitter-notes__language dd')?.textContent).toContain('Spanish');
      expect(own.querySelector('.submitter-notes__language dd')?.textContent).toContain('Spoken Spanish');
      expect(own.querySelector('.submitter-notes__subjects dd')?.textContent).toBe('Wellness cults');
      expect(own.querySelector('.submitter-notes__terms dd')?.textContent).toBe('retreat, guru');
      expect([...own.querySelectorAll('.submitter-notes__wrong dd')].map(d => d.textContent)).toEqual([
        'Scientology: only mentioned', 'NXIVM'
      ]);
      expect(card(A).querySelector('textarea')).toBeNull();
    });

    it("shows the matched podcast's language, and nothing for a result without either", async () => {
      await create(withNotes());
      expect(card(A).querySelector('.podcast-language')?.textContent).toBe('Podcast language: French (Français)');
      expect(block(B)).toBeNull();
      expect(card(B).querySelector('.podcast-language')).toBeNull();
    });
  });
});
