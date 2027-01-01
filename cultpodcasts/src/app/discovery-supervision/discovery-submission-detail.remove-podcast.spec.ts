import { ComponentFixture, TestBed } from '@angular/core/testing';
import { PLATFORM_ID, provideZonelessChangeDetection } from '@angular/core';
import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { BehaviorSubject, of, throwError } from 'rxjs';
import { environment } from '../../environments/environment';
import { AuthServiceWrapper } from '../auth-service-wrapper.class';
import { DiscoveryPodcast, DiscoveryResult } from '../discovery-result.interface';
import { DiscoverySubmissionDetailComponent } from './discovery-submission-detail.component';
import { DiscoverySubmissionsService } from './discovery-submissions.service';
import { DiscoverySubmissionDetail } from './discovery-supervision.models';

const A = 'aaaaaaaa-0000-4000-8000-000000000001';
const B = 'aaaaaaaa-0000-4000-8000-000000000002';
const C = 'aaaaaaaa-0000-4000-8000-000000000003';
/** The submission read sends an empty id for every matching podcast. */
const NO_ID = '00000000-0000-0000-0000-000000000000';

const northwind = (visible: boolean): DiscoveryPodcast => ({ id: NO_ID, name: 'Northwind', visible, visibleEpisodes: 0 });
const harbour: DiscoveryPodcast = { id: NO_ID, name: 'Harbour', visible: true, visibleEpisodes: 3 };

function result(id: string, podcast: DiscoveryPodcast | null): DiscoveryResult {
  return {
    id, urls: {} as never, episodeName: id, showName: 'Northwind', episodeDescription: 'd', showDescription: undefined,
    released: new Date('2026-10-01T10:00:00Z'), duration: undefined, subjects: [], youTubeViews: undefined,
    youTubeChannelMembers: undefined, containsSyntheticMedia: undefined, guests: undefined, imageUrl: undefined,
    enrichedTimeFromApple: false, enrichedUrlFromSpotify: false, matchingPodcasts: podcast ? [podcast] : null,
    acceptProbability: 0.7, autoHidden: false, isFocused: undefined
  };
}

function detail(removed: boolean, overrides: Partial<DiscoverySubmissionDetail> = {}): DiscoverySubmissionDetail {
  return {
    id: 's1', status: 'Pending', etag: 'e1', canReview: true, submitterSubject: 'ai-bot',
    submittedAt: new Date('2026-10-11T10:00:00Z'), submitterAcceptedResultIds: [A, B, C], itemComments: [],
    reports: [{
      id: 'r1', discoveryBegan: new Date('2026-10-11T09:00:00Z'), state: 'PendingSupervisor',
      results: [
        result(A, removed ? northwind(false) : null),
        result(B, northwind(!removed)),
        result(C, harbour)
      ]
    }],
    history: [],
    ...overrides
  };
}

describe('DiscoverySubmissionDetailComponent: Remove podcast', () => {
  let fixture: ComponentFixture<DiscoverySubmissionDetailComponent>;
  let http: HttpTestingController;
  let get: ReturnType<typeof vi.fn>;
  let saveReview: ReturnType<typeof vi.fn>;
  let snackOpen: ReturnType<typeof vi.fn>;
  let confirmed: boolean;

  const banUrl = new URL(`/discovery-curation/${A}/ban`, environment.api).toString();
  const el = () => fixture.nativeElement as HTMLElement;
  const settle = async () => {
    for (let i = 0; i < 10; i++) await Promise.resolve();
    await fixture.whenStable();
    fixture.detectChanges();
  };

  beforeEach(async () => {
    get = vi.fn().mockReturnValueOnce(of(detail(false))).mockReturnValue(of(detail(true)));
    saveReview = vi.fn().mockReturnValue(of({ submissionId: 's1', status: 'Pending', etag: 'e2' }));
    snackOpen = vi.fn();
    confirmed = true;
    await TestBed.configureTestingModule({
      imports: [DiscoverySubmissionDetailComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ id: 's1' }), data: {} } } },
        { provide: DiscoverySubmissionsService, useValue: { get, saveReview } },
        {
          provide: AuthServiceWrapper,
          useValue: { roles: new BehaviorSubject(['Supervisor']), authService: { getAccessTokenSilently: () => of('token') } }
        },
        { provide: MatDialog, useValue: { open: () => ({ afterClosed: () => of({ result: confirmed }) }) } },
        { provide: MatSnackBar, useValue: { open: snackOpen } }
      ]
    }).compileComponents();
    fixture = TestBed.createComponent(DiscoverySubmissionDetailComponent);
    http = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
    await settle();
  });

  /** Card menu "Remove podcast", answered as `confirmed` says (Yes by default). */
  async function removeFromFirstCard(): Promise<void> {
    (el().querySelector(`.review-item[data-result-id="${A}"] button.ban-channel`) as HTMLButtonElement).click();
    await settle();
  }

  async function answer(status: number, body: string | null = ''): Promise<void> {
    const request = http.expectOne(banUrl);
    expect(request.request.method).toBe('POST');
    request.flush(body, { status, statusText: 'x' });
    await settle();
  }

  it('sends the ban, re-reads the submission, unticks every card of that podcast and saves the review', async () => {
    await removeFromFirstCard();
    await answer(202);

    expect(saveReview).toHaveBeenCalledTimes(1);
    expect(saveReview.mock.calls[0][1]).toMatchObject({ etag: 'e1', acceptedResultIds: [C] });
    expect(snackOpen.mock.calls.at(-1)?.[0]).toBe('Northwind removed. 2 pick(s) unticked and saved.');
    http.verify();
  });

  it.each([
    [401, '', 'needs the curate permission'],
    [404, '{"error":"Discovery result was not found in an open report."}', 'no longer in an open report'],
    [409, '{"error":"More than one podcast matches this channel."}', 'More than one podcast matches this channel.']
  ])('says why when the ban answers %i, and changes nothing', async (status, body, message) => {
    await removeFromFirstCard();
    await answer(status, body);

    expect(el().querySelector('.supervision-error')?.textContent).toContain(message);
    expect(saveReview).not.toHaveBeenCalled();
    expect(get).toHaveBeenCalledTimes(1);
  });

  const errorText = () => el().querySelector('.supervision-error')?.textContent ?? '';
  const applyText = () => el().querySelector('button.apply')?.textContent;

  async function saveDraft(): Promise<void> {
    await fixture.componentInstance.saveDraft();
    await settle();
  }

  it('sends no ban when the confirmation is answered No', async () => {
    confirmed = false;
    await removeFromFirstCard();

    http.expectNone(banUrl);
    expect(saveReview).not.toHaveBeenCalled();
    expect(get).toHaveBeenCalledTimes(1);
    expect(applyText()).toContain('Apply 3');
  });

  it('keeps unsaved picks and comments on screen and saves them with the removal', async () => {
    const component = fixture.componentInstance;
    component.toggle({ id: C, selected: false });
    component.setReportComment('Check the dates');
    component.setItemComment(C, 'Not this one');
    await settle();
    // What the server holds after the save.
    saveReview.mockImplementation(() => {
      get.mockReturnValue(of(detail(true, {
        etag: 'e2', supervisorAcceptedResultIds: [], reportComment: 'Check the dates',
        itemComments: [{ resultId: C, comment: 'Not this one' }]
      })));
      return of({ submissionId: 's1', status: 'Pending', etag: 'e2' });
    });

    await removeFromFirstCard();
    await answer(202);

    expect(saveReview.mock.calls[0][1]).toEqual({
      etag: 'e1', acceptedResultIds: [], reportComment: 'Check the dates',
      itemComments: [{ resultId: C, comment: 'Not this one' }]
    });
    expect(applyText()).toContain('Apply 0');
    expect((el().querySelector('.report-comment textarea') as HTMLTextAreaElement).value).toBe('Check the dates');
    expect((el().querySelector('.review-item__comment textarea') as HTMLTextAreaElement).value).toBe('Not this one');
  });

  it('leaves a card ticked when its visible podcast only shares the removed name', async () => {
    const twin = 'aaaaaaaa-0000-4000-8000-000000000004';
    const withTwin = detail(true, { submitterAcceptedResultIds: [A, B, C, twin] });
    withTwin.reports[0].results.push(result(twin, northwind(true)));
    get.mockReturnValue(of(withTwin));

    await removeFromFirstCard();
    await answer(202);

    expect(saveReview.mock.calls[0][1].acceptedResultIds).toEqual([C, twin]);
  });

  it('unticks the card and says so when the submission cannot be re-read after the ban', async () => {
    get.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 500 })));
    await removeFromFirstCard();
    await answer(202);

    expect(errorText()).toContain('The podcast was removed, but the submission could not be re-read');
    expect(errorText()).toContain('This card has been unticked but that is not saved yet');
    expect(errorText()).toContain('it is saved automatically');
    expect(applyText()).toContain('Apply 2');
    expect(saveReview).not.toHaveBeenCalled();
  });

  it('reports a failed refresh, not a failed save, and saves again with the new etag', async () => {
    get.mockReturnValueOnce(of(detail(true))).mockReturnValue(throwError(() => new HttpErrorResponse({ status: 500 })));
    await removeFromFirstCard();
    await answer(202);

    expect(errorText()).toContain('removed and the review saved, but the page could not be refreshed');
    expect(errorText()).not.toContain('not saved');

    await saveDraft();
    expect(saveReview.mock.calls[1][1]).toMatchObject({ etag: 'e2', acceptedResultIds: [C] });
  });

  it('says the review was not saved when the save is refused, and keeps the cards unticked', async () => {
    saveReview.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 409 })));
    await removeFromFirstCard();
    await answer(202);

    expect(el().querySelector('.supervision-error')?.textContent).toContain('the review was not saved');
    expect(el().querySelector('button.apply')?.textContent).toContain('Apply 1');
  });
});
