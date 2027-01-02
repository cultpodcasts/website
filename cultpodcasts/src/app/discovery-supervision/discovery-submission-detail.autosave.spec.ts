import { ComponentFixture, TestBed } from '@angular/core/testing';
import { PLATFORM_ID, provideZonelessChangeDetection } from '@angular/core';
import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { BehaviorSubject, Observable, Subject, of, throwError } from 'rxjs';
import { AuthServiceWrapper } from '../auth-service-wrapper.class';
import { DiscoveryBanService } from '../discovery-ban.service';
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
  let removeSubjectSuggestion: ReturnType<typeof vi.fn>;
  let snack: ReturnType<typeof vi.fn>;
  let ban: ReturnType<typeof vi.fn>;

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
    removeSubjectSuggestion = vi.fn().mockReturnValue(of(undefined));
    snack = vi.fn();
    ban = vi.fn().mockResolvedValue(undefined);
    await TestBed.configureTestingModule({
      imports: [DiscoverySubmissionDetailComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([]),
        provideHttpClient(),
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ id: 's1' }), data: {} } } },
        { provide: DiscoverySubmissionsService, useValue: { get, saveReview, apply, removeSubjectSuggestion } },
        {
          provide: AuthServiceWrapper,
          useValue: { roles: new BehaviorSubject(['Supervisor']), authService: { getAccessTokenSilently: () => of('token') } }
        },
        { provide: DiscoveryBanService, useValue: { send: ban } },
        { provide: MatDialog, useValue: { open: vi.fn() } },
        { provide: MatSnackBar, useValue: { open: snack } }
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

  const failWith = (status: number) => throwError(() => new HttpErrorResponse({ status }));
  const savedBySomeoneElse = () => {
    stored = detail({ etag: 'other', supervisorAcceptedResultIds: [] });
    return failWith(409);
  };
  const warning = () => el().querySelector('.autosave-error')?.textContent ?? '';
  const notSavedSnacks = () => snack.mock.calls.filter(c => String(c[0]).includes('were not saved')).length;
  /** The snack bar left on screen: each open replaces the one before. */
  const lastSnack = () => String(snack.mock.calls.at(-1)?.[0]);

  it('stays off, with its warning, through two failed commands after a conflict', async () => {
    component.toggle({ id: B, selected: true });
    saveReview.mockImplementationOnce(savedBySomeoneElse).mockImplementationOnce(() => failWith(500));

    await component.saveDraft();
    await flush();
    await component.saveDraft();
    await flush();
    component.setReportComment('More');
    await wait();

    expect(saveReview).toHaveBeenCalledTimes(2);
    expect(warning()).toContain('Someone else changed this submission');
  });

  it('saves by itself again once the supervisor\u2019s own save succeeds after a conflict', async () => {
    component.toggle({ id: B, selected: true });
    saveReview.mockImplementationOnce(savedBySomeoneElse);
    await wait();
    // The first Save draft still has the old etag; the page then re-reads theirs.
    saveReview.mockImplementationOnce(() => failWith(409));
    await component.saveDraft();
    await flush();
    await component.saveDraft();
    await flush();
    expect(warning()).toBe('');

    component.setReportComment('After');
    await wait();

    expect(saveReview).toHaveBeenCalledTimes(4);
    expect(sent(3).reportComment).toBe('After');
  });

  it('carries on after a save whose response was lost, without blaming someone else', async () => {
    saveReview.mockImplementationOnce((_id: string, body: DiscoverySubmissionReviewRequest) => {
      store(body);
      return failWith(0);
    });
    component.toggle({ id: B, selected: true });
    await wait();
    saveReview.mockImplementationOnce(() => failWith(409));

    component.setReportComment('More');
    await wait();

    expect(sent(2)).toMatchObject({ etag: 'e2', reportComment: 'More' });
    expect(stored.reportComment).toBe('More');
    expect(warning()).toBe('');
  });

  it('stops when a save without an answer is followed by someone else\u2019s review', async () => {
    saveReview.mockImplementationOnce(() => failWith(0)).mockImplementationOnce(savedBySomeoneElse);
    component.toggle({ id: B, selected: true });
    await wait();
    component.setReportComment('More');
    await wait();

    expect(saveReview).toHaveBeenCalledTimes(2);
    expect(warning()).toContain('Someone else changed this submission');
  });

  it('keeps saving by itself after a Save draft whose response was lost', async () => {
    component.toggle({ id: B, selected: true });
    saveReview.mockImplementationOnce((_id: string, body: DiscoverySubmissionReviewRequest) => {
      store(body);
      return failWith(0);
    });

    await component.saveDraft();
    await flush();
    component.setReportComment('More');
    await wait();

    expect(warning()).toBe('');
    expect(stored.reportComment).toBe('More');
  });

  it('saves when the tab is hidden', async () => {
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    component.toggle({ id: B, selected: true });

    document.dispatchEvent(new Event('visibilitychange'));
    await flush();
    visibility.mockRestore();

    expect(saveReview).toHaveBeenCalledTimes(1);
    expect(sent(0).acceptedResultIds).toEqual([A, B]);
  });

  it('removes a suggestion only after the save on its way, and saves a change made meanwhile', async () => {
    const first = new Subject<unknown>();
    saveReview.mockReturnValueOnce(first);
    component.toggle({ id: B, selected: true });
    await wait();

    const removing = component.removeSuggestion(B, 'sug1');
    component.setReportComment('Meanwhile');
    await wait();
    expect(removeSubjectSuggestion).not.toHaveBeenCalled();
    expect(saveReview).toHaveBeenCalledTimes(1);
    first.next(store(sent(0)));
    first.complete();
    await removing;
    await wait();

    expect(removeSubjectSuggestion).toHaveBeenCalledWith('s1', 'sug1');
    expect(sent(1)).toMatchObject({ etag: 'e2', reportComment: 'Meanwhile' });
  });

  it('says so when the save made on leaving the page fails', async () => {
    saveReview.mockReturnValue(failWith(500));
    component.toggle({ id: B, selected: true });
    fixture.destroy();
    await flush();

    expect(notSavedSnacks()).toBe(1);
  });

  it('says so when the page is left while saving by itself is off', async () => {
    saveReview.mockReturnValue(failWith(409));
    component.toggle({ id: B, selected: true });
    await wait();
    expect(notSavedSnacks()).toBe(0);

    fixture.destroy();

    expect(notSavedSnacks()).toBe(1);
    expect(saveReview).toHaveBeenCalledTimes(1);
  });

  describe('with Remove podcast', () => {
    const removeB = () => component.removePodcast(result(B));
    const pickB = () => component.toggle({ id: B, selected: true });

    it('waits for the save on its way, then saves the removal with the new etag', async () => {
      const first = new Subject<unknown>();
      saveReview.mockReturnValueOnce(first);
      pickB();
      await wait();

      const removing = removeB();
      await flush();
      expect(ban).not.toHaveBeenCalled();
      first.next(store(sent(0)));
      first.complete();
      await removing;
      await wait();

      expect(saveReview).toHaveBeenCalledTimes(2);
      expect(sent(1)).toMatchObject({ etag: 'e2', acceptedResultIds: [A] });
      expect(warning()).toBe('');
    });

    it('unticks but does not save once someone else has changed the submission', async () => {
      saveReview.mockImplementationOnce(savedBySomeoneElse);
      pickB();
      await wait();

      await removeB();
      await wait();

      expect(saveReview).toHaveBeenCalledTimes(1);
      expect(el().querySelector('button.apply')?.textContent).toContain('Apply 1');
      expect(warning()).toContain('Someone else changed this submission');
      expect(snack.mock.calls.at(-1)?.[0]).toContain('unticked but not saved');
    });

    it('does not save when the re-read after the ban is the first sight of someone else\u2019s review', async () => {
      pickB();
      ban.mockImplementation(async () => {
        stored = detail({ etag: 'other', supervisorAcceptedResultIds: [] });
      });

      await removeB();
      await wait();

      expect(saveReview).not.toHaveBeenCalled();
      expect(warning()).toContain('Someone else changed this submission');
    });

    it('saves a change made during a removal that failed', async () => {
      let refuse!: (error: unknown) => void;
      ban.mockReturnValue(new Promise<void>((_resolve, reject) => refuse = reject));
      const removing = removeB();
      await flush();
      component.setReportComment('Meanwhile');
      await wait();
      expect(saveReview).not.toHaveBeenCalled();

      refuse(new HttpErrorResponse({ status: 500 }));
      await removing;
      await wait();

      expect(sent(0)).toMatchObject({ reportComment: 'Meanwhile', acceptedResultIds: [A] });
    });

    it('saves the untick again by itself when the removal\u2019s save fails', async () => {
      pickB();
      saveReview.mockImplementationOnce(() => failWith(500));

      await removeB();
      await wait();

      expect(saveReview).toHaveBeenCalledTimes(2);
      expect(sent(1).acceptedResultIds).toEqual([A]);
    });

    it('says so when the page is left during a removal whose save is refused', async () => {
      pickB();
      let banned!: () => void;
      ban.mockReturnValue(new Promise<void>(resolve => banned = resolve));
      saveReview.mockImplementationOnce(savedBySomeoneElse);
      const removing = removeB();
      await flush();

      fixture.destroy();
      banned();
      await removing;

      expect(lastSnack()).toContain('were not saved');
    });

    it('says so when the page is left during a removal whose re-read finds another review, with nothing to untick', async () => {
      component.setReportComment('Unsaved');
      let banned!: () => void;
      ban.mockReturnValue(new Promise<void>(resolve => banned = resolve));
      const removing = removeB();
      await flush();

      fixture.destroy();
      stored = detail({ etag: 'other', supervisorAcceptedResultIds: [] });
      banned();
      await removing;

      expect(lastSnack()).toContain('were not saved');
      expect(saveReview).not.toHaveBeenCalled();
    });

    it('says so last when the page is left during a suggestion removal that finds another review', async () => {
      component.setReportComment('Unsaved');
      let removed!: () => void;
      removeSubjectSuggestion.mockReturnValue(new Observable<void>(subscriber => {
        removed = () => { subscriber.next(); subscriber.complete(); };
      }));
      const removing = component.removeSuggestion(B, 'sug1');
      await flush();

      fixture.destroy();
      stored = detail({ etag: 'other', supervisorAcceptedResultIds: [] });
      removed();
      await removing;

      expect(lastSnack()).toContain('were not saved');
    });

    it('does not blame someone else for our own save whose response was lost', async () => {
      saveReview.mockImplementationOnce((_id: string, body: DiscoverySubmissionReviewRequest) => {
        store(body);
        return failWith(0);
      });
      pickB();
      await wait();

      await removeB();
      await wait();

      expect(warning()).not.toContain('Someone else');
      expect(stored.supervisorAcceptedResultIds).toEqual([A]);
    });

    it('drops the removal\u2019s not-saved message once the retry saves', async () => {
      pickB();
      saveReview.mockImplementationOnce(() => failWith(500));

      await removeB();
      fixture.detectChanges();
      expect(el().textContent).toContain('the review was not saved');
      await wait();

      expect(el().textContent).not.toContain('the review was not saved');
    });

    it('stops saving by itself when the removal\u2019s save is refused as a conflict', async () => {
      pickB();
      saveReview.mockImplementationOnce(savedBySomeoneElse);

      await removeB();
      await wait();

      expect(saveReview).toHaveBeenCalledTimes(1);
      expect(warning()).toContain('Someone else changed this submission');
    });
  });
});
