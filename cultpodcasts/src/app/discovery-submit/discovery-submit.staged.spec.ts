import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { MatDialog, MatDialogRef } from '@angular/material/dialog';
import { of } from 'rxjs';
import { AuthServiceWrapper } from '../auth-service-wrapper.class';
import { DiscoveryInfoService } from '../discovery-info.service';
import { environment } from '../../environments/environment';
import { DiscoverySubmitComponent } from './discovery-submit.component';

/** With submitStaging on, a discovery result becomes a staged item (message Staged, stagedSubmissionId): #757 links it to Resume. */
describe('DiscoverySubmitComponent staged outcomes', () => {
  let http: HttpTestingController;
  let close: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    TestBed.resetTestingModule();
    close = vi.fn();
    TestBed.configureTestingModule({
      imports: [DiscoverySubmitComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: MatDialogRef, useValue: { close } },
        { provide: AuthServiceWrapper, useValue: { authService: { getAccessTokenSilently: vi.fn().mockReturnValue(of('token')) } } },
        { provide: DiscoveryInfoService, useValue: { getDiscoveryInfo: vi.fn() } }
      ]
    });
    http = TestBed.inject(HttpTestingController);
  });

  async function submit(body: object, resultIds = ['r1', 'r2']) {
    const fixture = TestBed.createComponent(DiscoverySubmitComponent);
    vi.spyOn(fixture.debugElement.injector.get(MatDialog), 'open');
    const done = fixture.componentInstance.submit({ documentIds: ['d1'], resultIds });
    const req = await vi.waitFor(() => http.expectOne(new URL('/discovery-curation', environment.api).toString()));
    req.flush(body);
    await done;
    return fixture.componentInstance;
  }

  it('closes with the staged ids of the Staged results, and the ingested episode ids separately', async () => {
    await submit({
      message: 'ok',
      errorsOccurred: false,
      results: [
        { discoveryItemId: 'r1', message: 'Staged', podcastId: undefined, episodeId: undefined, stagedSubmissionId: 's1' },
        { discoveryItemId: 'r2', message: 'Created', podcastId: 'p1', episodeId: 'e1' }
      ]
    });
    expect(close).toHaveBeenCalledWith(expect.objectContaining({ stagedSubmissionIds: ['s1'], episodeIds: ['p1/e1'] }));
  });

  it('with the server flag off no result is staged, so the state carries no staged ids', async () => {
    await submit({ message: 'ok', errorsOccurred: false, results: [{ discoveryItemId: 'r1', message: 'Created', podcastId: 'p1', episodeId: 'e1' }] }, ['r1']);
    expect(close.mock.calls[0][0].stagedSubmissionIds).toEqual([]);
  });

  it('keeps the staged ids when another result errored, so Resume is still offered', async () => {
    const component = await submit({
      message: 'ok',
      errorsOccurred: true,
      results: [
        { discoveryItemId: 'r1', message: 'Staged', stagedSubmissionId: 's1' },
        { discoveryItemId: 'r2', message: 'Error' }
      ]
    });
    expect(component.submitState().stagedSubmissionIds).toEqual(['s1']);
    expect(component.submitState().erroredItems).toEqual(['r2']);
  });
});
