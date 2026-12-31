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
        { provide: MatDialog, useValue: { open: () => ({ afterClosed: () => of({ result: true }) }) } },
        { provide: MatSnackBar, useValue: { open: snackOpen } }
      ]
    }).compileComponents();
    fixture = TestBed.createComponent(DiscoverySubmissionDetailComponent);
    http = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
    await settle();
  });

  /** Card menu "Remove podcast", confirmed with Yes. */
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

  it('says the review was not saved when the save is refused, and keeps the cards unticked', async () => {
    saveReview.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 409 })));
    await removeFromFirstCard();
    await answer(202);

    expect(el().querySelector('.supervision-error')?.textContent).toContain('the review was not saved');
    expect(el().querySelector('button.apply')?.textContent).toContain('Apply 1');
  });
});
