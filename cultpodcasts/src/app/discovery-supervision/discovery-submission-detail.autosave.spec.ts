import { ComponentFixture, TestBed } from '@angular/core/testing';
import { PLATFORM_ID, provideZonelessChangeDetection } from '@angular/core';
import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { BehaviorSubject, Subject, of, throwError } from 'rxjs';
import { AuthServiceWrapper } from '../auth-service-wrapper.class';
import { DiscoveryResult } from '../discovery-result.interface';
import { DiscoverySubmissionDetailComponent, REVIEW_AUTOSAVE_DELAY_MS } from './discovery-submission-detail.component';
import { DiscoverySubmissionsService } from './discovery-submissions.service';
import { DiscoverySubmissionDetail, DiscoverySubmissionReviewRequest } from './discovery-supervision.models';

const A = 'aaaaaaaa-0000-4000-8000-000000000001';
const B = 'aaaaaaaa-0000-4000-8000-000000000002';

function result(id: string): DiscoveryResult {
  return {
    id, urls: {} as never, episodeName: id, showName: 'Show', episodeDescription: 'd', showDescription: undefined,
    released: new Date('2026-10-01T10:00:00Z'), duration: undefined, subjects: [], youTubeViews: undefined,
    youTubeChannelMembers: undefined, containsSyntheticMedia: undefined, guests: undefined, imageUrl: undefined,
    enrichedTimeFromApple: false, enrichedUrlFromSpotify: false, matchingPodcasts: null,
    acceptProbability: 0.7, autoHidden: false, isFocused: undefined
  };
}

function detail(overrides: Partial<DiscoverySubmissionDetail> = {}): DiscoverySubmissionDetail {
  return {
    id: 's1', status: 'Pending', etag: 'e1', canReview: true, submitterSubject: 'ai-bot',
    submittedAt: new Date('2026-10-11T10:00:00Z'), submitterAcceptedResultIds: [A], itemComments: [],
    reports: [{
      id: 'r1', discoveryBegan: new Date('2026-10-11T09:00:00Z'), state: 'PendingSupervisor',
      results: [result(A), result(B)]
    }],
    history: [],
    ...overrides
  };
}

describe('DiscoverySubmissionDetailComponent: picks and comments are saved as they change (#937)', () => {
  let fixture: ComponentFixture<DiscoverySubmissionDetailComponent>;
  let component: DiscoverySubmissionDetailComponent;
  /** What the server holds: saves write it, reads return it. */
  let stored: DiscoverySubmissionDetail;
  let saves: number;
  let get: ReturnType<typeof vi.fn>;
  let saveReview: ReturnType<typeof vi.fn>;
  let apply: ReturnType<typeof vi.fn>;

  const el = () => fixture.nativeElement as HTMLElement;
  const flush = async () => {
    for (let i = 0; i < 20; i++) await Promise.resolve();
    fixture.detectChanges();
  };
  const wait = async (ms = REVIEW_AUTOSAVE_DELAY_MS) => {
    await vi.advanceTimersByTimeAsync(ms);
    await flush();
  };
  const store = (body: DiscoverySubmissionReviewRequest) => {
    stored = {
      ...stored,
      etag: `e${++saves + 1}`,
      supervisorAcceptedResultIds: body.acceptedResultIds,
      reportComment: body.reportComment,
      itemComments: body.itemComments ?? []
    };
    return { submissionId: 's1', status: 'Pending' as const, etag: stored.etag };
  };
  const sent = (call: number) => saveReview.mock.calls[call][1] as DiscoverySubmissionReviewRequest;

  async function openPage(): Promise<void> {
    fixture = TestBed.createComponent(DiscoverySubmissionDetailComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await flush();
  }

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    stored = detail();
    saves = 0;
    get = vi.fn().mockImplementation(() => of(stored));
    saveReview = vi.fn().mockImplementation((_id: string, body: DiscoverySubmissionReviewRequest) => of(store(body)));
    apply = vi.fn().mockReturnValue(of({ submissionId: 's1', status: 'Applied', itemOutcomes: [] }));
    await TestBed.configureTestingModule({
      imports: [DiscoverySubmissionDetailComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([]),
        provideHttpClient(),
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ id: 's1' }), data: {} } } },
        { provide: DiscoverySubmissionsService, useValue: { get, saveReview, apply } },
        {
          provide: AuthServiceWrapper,
          useValue: { roles: new BehaviorSubject(['Supervisor']), authService: { getAccessTokenSilently: () => of('token') } }
        },
        { provide: MatDialog, useValue: { open: vi.fn() } },
        { provide: MatSnackBar, useValue: { open: vi.fn() } }
      ]
    }).compileComponents();
    await openPage();
  });

  afterEach(() => vi.useRealTimers());

  it('saves a burst of changes once, and a reload shows them', async () => {
    component.toggle({ id: B, selected: true });
    component.setItemComment(B, 'Good one');
    component.setReportComment('Looks right');
    expect(saveReview).not.toHaveBeenCalled();
    await wait();

    expect(saveReview).toHaveBeenCalledTimes(1);
    expect(sent(0)).toEqual({
      etag: 'e1', acceptedResultIds: [A, B], reportComment: 'Looks right',
      itemComments: [{ resultId: B, comment: 'Good one' }]
    });

    fixture.destroy();
    await openPage();
    expect(el().querySelector('button.apply')?.textContent).toContain('Apply 2');
    expect((el().querySelector('.report-comment textarea') as HTMLTextAreaElement).value).toBe('Looks right');
    expect((el().querySelector('.review-item__comment textarea') as HTMLTextAreaElement).value).toBe('Good one');
    expect(saveReview).toHaveBeenCalledTimes(1);
  });

  it('saves a change made during a save afterwards, with the new etag', async () => {
    const first = new Subject<unknown>();
    saveReview.mockReturnValueOnce(first);
    component.toggle({ id: B, selected: true });
    await wait();
    component.setReportComment('Later');
    await wait();
    expect(saveReview).toHaveBeenCalledTimes(1);

    first.next(store(sent(0)));
    first.complete();
    await flush();
    await wait();

    expect(sent(1)).toMatchObject({ etag: 'e2', reportComment: 'Later', acceptedResultIds: [A, B] });
  });

  it('stops saving by itself once someone else has changed the submission', async () => {
    saveReview.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 409 })));
    component.toggle({ id: B, selected: true });
    await wait();
    component.setReportComment('More');
    await wait();

    expect(saveReview).toHaveBeenCalledTimes(1);
    expect(el().querySelector('.autosave-error')?.textContent).toContain('Someone else changed this submission');
    expect(el().querySelector('button.apply')?.textContent).toContain('Apply 2');
  });

  it('tries again with the next change after a failed save', async () => {
    saveReview.mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: 500 })));
    component.toggle({ id: B, selected: true });
    await wait();
    expect(el().querySelector('.autosave-error')?.textContent).toContain('not saved yet');

    component.setReportComment('More');
    await wait();

    expect(sent(1)).toMatchObject({ acceptedResultIds: [A, B], reportComment: 'More' });
    expect(el().querySelector('.autosave-error')).toBeNull();
  });

  it('saves at once when the page is left before the delay is up', async () => {
    component.toggle({ id: B, selected: true });
    fixture.destroy();
    await flush();

    expect(sent(0).acceptedResultIds).toEqual([A, B]);
  });

  it('saves and asks the browser to wait when reloaded before the delay is up, and not once saved', async () => {
    const leave = () => {
      const event = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };
    component.toggle({ id: B, selected: true });

    expect(leave()).toBe(true);
    await flush();

    expect(saveReview).toHaveBeenCalledTimes(1);
    expect(leave()).toBe(false);
  });

  it('applies with the etag of a save still on its way', async () => {
    const first = new Subject<unknown>();
    saveReview.mockReturnValueOnce(first);
    component.toggle({ id: B, selected: true });
    await wait();

    const applying = component.apply();
    await flush();
    expect(apply).not.toHaveBeenCalled();
    first.next(store(sent(0)));
    first.complete();
    await applying;

    expect(saveReview).toHaveBeenCalledTimes(1);
    expect(apply).toHaveBeenCalledWith('s1', 'e2', [A, B]);
  });

  it('does not save over a review someone else saved while a command failed', async () => {
    component.toggle({ id: B, selected: true });
    saveReview.mockImplementationOnce(() => {
      stored = detail({ etag: 'other', supervisorAcceptedResultIds: [] });
      return throwError(() => new HttpErrorResponse({ status: 409 }));
    });

    await component.saveDraft();
    await flush();
    await wait();

    expect(saveReview).toHaveBeenCalledTimes(1);
  });
});
