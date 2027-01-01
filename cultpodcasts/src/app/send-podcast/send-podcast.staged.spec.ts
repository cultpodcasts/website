import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { MatDialogRef } from '@angular/material/dialog';
import { of } from 'rxjs';
import { AuthServiceWrapper } from '../auth-service-wrapper.class';
import { environment } from '../../environments/environment';
import { ShareMode } from '../share-mode.enum';
import { StagedSubmissionLauncher } from '../staged-submission-launcher.service';
import { SubmitSeriesResolveService } from '../submit-series-resolve.service';
import {
  azureSubmitCreated,
  azureSubmitStaged,
  d1SubmitOk,
  stagedIds,
  submitUrlIds,
  submitUrlUrls,
  SUBMIT_STAGING_HEADER
} from '../submit-url-contract';
import { SendPodcastComponent } from './send-podcast.component';

/** Staged submissions S13 (website #756, #958): who opts in with X-Submit-Staging, and reading a { staged } outcome. */
describe('SendPodcastComponent staged submit', () => {
  let http: HttpTestingController;
  let dialogRef: { close: ReturnType<typeof vi.fn> };
  let launcher: { afterStagedSubmit: ReturnType<typeof vi.fn> };
  const submitUrl = new URL('/submit', environment.api).toString();
  const share = {
    url: new URL(submitUrlUrls.general),
    podcastId: undefined,
    podcastName: undefined,
    shareMode: ShareMode.Text
  };

  function configure(roles: string[], signedIn: boolean) {
    dialogRef = { close: vi.fn() };
    launcher = { afterStagedSubmit: vi.fn().mockResolvedValue(undefined) };
    if (signedIn) {
      localStorage.setItem('hasLoggedIn', 'true');
    } else {
      localStorage.removeItem('hasLoggedIn');
    }
    TestBed.configureTestingModule({
      imports: [SendPodcastComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: MatDialogRef, useValue: dialogRef },
        {
          provide: AuthServiceWrapper,
          useValue: {
            authService: { isAuthenticated$: of(signedIn), getAccessTokenSilently: () => of('token') },
            roles: of(roles)
          }
        },
        { provide: SubmitSeriesResolveService, useValue: {} },
        { provide: StagedSubmissionLauncher, useValue: launcher }
      ]
    });
    http = TestBed.inject(HttpTestingController);
    return TestBed.createComponent(SendPodcastComponent).componentInstance;
  }

  afterEach(() => localStorage.removeItem('hasLoggedIn'));

  it.each([['Curator'], ['Admin']])('sends no staging header for a %s, so the submit adds at once (#958)', async role => {
    const component = configure([role], true);
    const done = component.submit(share);
    const request = await vi.waitFor(() => http.expectOne(submitUrl));
    expect(request.request.headers.has(SUBMIT_STAGING_HEADER)).toBe(false);
    expect(request.request.headers.get('Authorization')).toBe('Bearer token');
    request.flush(azureSubmitCreated(submitUrlIds.pageId), { headers: { 'X-Origin': 'true' } });
    await done;
    expect(component.submitted).toBe(true);
  });

  it('sends X-Submit-Staging: 1 for a supervised curator', async () => {
    const component = configure(['Curator', 'SupervisedCurator'], true);
    const done = component.submit(share);
    const request = await vi.waitFor(() => http.expectOne(submitUrl));
    expect(request.request.headers.get(SUBMIT_STAGING_HEADER)).toBe('1');
    request.flush(azureSubmitStaged(stagedIds.stagedId));
    await done;
    expect(component.submitted).toBe(false);
  });

  it('hands a Curator the staged item when the server stages it', async () => {
    const component = configure(['Curator'], true);
    const done = component.submit(share);
    const request = await vi.waitFor(() => http.expectOne(submitUrl));
    const acknowledgement = azureSubmitStaged(stagedIds.stagedId, 'Episode', 'Medium');
    request.flush(acknowledgement);
    await done;
    expect(launcher.afterStagedSubmit).toHaveBeenCalledWith(acknowledgement, true);
    // Nothing is in the catalogue yet: callers must not say "Podcast Sent!".
    expect(component.submitted).toBe(false);
    expect(dialogRef.close).toHaveBeenCalledWith({ submitted: false, originResponse: undefined, staged: acknowledgement });
  });

  it('tells a Submitter the link awaits review instead of opening the Add dialog', async () => {
    const component = configure(['Submitter'], true);
    const done = component.submit(share);
    const request = await vi.waitFor(() => http.expectOne(submitUrl));
    const acknowledgement = azureSubmitStaged(stagedIds.stagedId);
    request.flush(acknowledgement);
    await done;
    expect(launcher.afterStagedSubmit).toHaveBeenCalledWith(acknowledgement, false);
  });

  it('is unchanged when staging is off at the server: the pre-staging success body still means submitted', async () => {
    const component = configure(['Curator'], true);
    const done = component.submit(share);
    const request = await vi.waitFor(() => http.expectOne(submitUrl));
    request.flush(azureSubmitCreated(submitUrlIds.pageId), { headers: { 'X-Origin': 'true' } });
    await done;
    expect(launcher.afterStagedSubmit).not.toHaveBeenCalled();
    expect(component.submitted).toBe(true);
    expect(dialogRef.close).toHaveBeenCalledWith({
      submitted: true,
      originResponse: azureSubmitCreated(submitUrlIds.pageId)
    });
  });

  it('does not opt a signed-out submit in: no bearer token, no staging header, the D1 body stays submitted', async () => {
    const component = configure([], false);
    const done = component.submit(share);
    const request = await vi.waitFor(() => http.expectOne(submitUrl));
    expect(request.request.headers.has(SUBMIT_STAGING_HEADER)).toBe(false);
    expect(request.request.headers.has('Authorization')).toBe(false);
    request.flush(d1SubmitOk);
    await done;
    expect(launcher.afterStagedSubmit).not.toHaveBeenCalled();
    expect(component.submitted).toBe(true);
  });
});
