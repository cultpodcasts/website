import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { MatDialogRef } from '@angular/material/dialog';
import { of } from 'rxjs';
import { AuthServiceWrapper } from '../auth-service-wrapper.class';
import { environment } from '../../environments/environment';
import { ShareMode } from '../share-mode.enum';
import { SendPodcastComponent } from './send-podcast.component';
import { SubmitSeriesResolveService } from '../submit-series-resolve.service';
import { TabBusyIndicatorService } from '../tab-busy-indicator.service';

describe('SendPodcastComponent tab busy favicon', () => {
  let http: HttpTestingController;
  let tabBusy: { start: ReturnType<typeof vi.fn>; stop: ReturnType<typeof vi.fn> };
  let dialogClose: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    tabBusy = { start: vi.fn(), stop: vi.fn() };
    dialogClose = vi.fn();
    TestBed.configureTestingModule({
      imports: [SendPodcastComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: MatDialogRef, useValue: { close: dialogClose } },
        {
          provide: AuthServiceWrapper,
          useValue: {
            authService: { isAuthenticated$: of(false), getAccessTokenSilently: () => of('token') },
            roles: of([])
          }
        },
        { provide: SubmitSeriesResolveService, useValue: {} },
        { provide: TabBusyIndicatorService, useValue: tabBusy }
      ]
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  const share = {
    url: new URL('https://open.spotify.com/episode/exampleEpisodeId012345'),
    podcastId: undefined,
    podcastName: undefined,
    shareMode: ShareMode.Text
  };

  it('starts tab busy on beginBusy and stops without notify on markSubmitError', () => {
    const fixture = TestBed.createComponent(SendPodcastComponent);
    const component = fixture.componentInstance;

    component.beginBusy();
    expect(tabBusy.start).toHaveBeenCalledTimes(1);
    expect(component.isSending()).toBe(true);

    component.markSubmitError('Something went wrong');
    expect(component.isSending()).toBe(false);
    expect(tabBusy.stop).toHaveBeenCalledTimes(1);
    expect(tabBusy.stop.mock.calls.some((args) => args[0]?.notify === true)).toBe(false);
  });

  it('stops tab busy on close only when this surface held', () => {
    const fixture = TestBed.createComponent(SendPodcastComponent);
    const component = fixture.componentInstance;

    component.beginBusy();
    component.close();
    expect(tabBusy.stop).toHaveBeenCalledTimes(1);
    expect(dialogClose).toHaveBeenCalled();
  });

  it('does not stop tab busy on close when this surface never held', () => {
    const fixture = TestBed.createComponent(SendPodcastComponent);
    const component = fixture.componentInstance;

    component.close();
    expect(tabBusy.start).not.toHaveBeenCalled();
    expect(tabBusy.stop).not.toHaveBeenCalled();
    expect(dialogClose).toHaveBeenCalled();
  });

  it('does not stop again on close after endBusy already released the hold', async () => {
    const fixture = TestBed.createComponent(SendPodcastComponent);
    const component = fixture.componentInstance;

    const done = component.submit(share);
    expect(tabBusy.start).toHaveBeenCalledTimes(1);
    const req = await vi.waitFor(() => http.expectOne(new URL('/submit', environment.api).toString()));
    req.flush({ episodeId: 'ep-1' }, { status: 200, statusText: 'OK' });
    await done;

    // finishSubmit → endBusy({ notify }) then close(); close must not steal another hold.
    expect(tabBusy.stop).toHaveBeenCalledTimes(1);
    expect(tabBusy.stop).toHaveBeenCalledWith(
      expect.objectContaining({
        notify: true,
        title: 'URL submitted'
      })
    );
    expect(dialogClose).toHaveBeenCalled();
  });

  it('stops tab busy with finish notify on successful submit', async () => {
    const fixture = TestBed.createComponent(SendPodcastComponent);
    const component = fixture.componentInstance;

    const done = component.submit(share);
    expect(tabBusy.start).toHaveBeenCalled();
    const req = await vi.waitFor(() => http.expectOne(new URL('/submit', environment.api).toString()));
    req.flush({ episodeId: 'ep-1' }, { status: 200, statusText: 'OK' });
    await done;

    expect(component.submitted).toBe(true);
    expect(tabBusy.stop).toHaveBeenCalledWith(
      expect.objectContaining({
        notify: true,
        title: 'URL submitted'
      })
    );
    expect(dialogClose).toHaveBeenCalled();
  });

  it('stops tab busy without finish notify on submit HTTP error', async () => {
    const fixture = TestBed.createComponent(SendPodcastComponent);
    const component = fixture.componentInstance;

    const done = component.submit(share);
    const req = await vi.waitFor(() => http.expectOne(new URL('/submit', environment.api).toString()));
    req.flush(
      { rejected: true, message: 'Nope' },
      { status: 400, statusText: 'Bad Request' }
    );
    await done;

    expect(component.submitError()).toBe(true);
    expect(component.isSending()).toBe(false);
    expect(tabBusy.stop).toHaveBeenCalledTimes(1);
    expect(tabBusy.stop.mock.calls.some((args) => args[0]?.notify === true)).toBe(false);
  });

  it('stops tab busy on destroy only when this surface held', () => {
    const fixture = TestBed.createComponent(SendPodcastComponent);
    const component = fixture.componentInstance;
    component.beginBusy();
    fixture.destroy();
    expect(tabBusy.stop).toHaveBeenCalledTimes(1);
  });

  it('does not stop tab busy on destroy when this surface never held', () => {
    const fixture = TestBed.createComponent(SendPodcastComponent);
    fixture.destroy();
    expect(tabBusy.start).not.toHaveBeenCalled();
    expect(tabBusy.stop).not.toHaveBeenCalled();
  });

  it('beginBusy re-entry does not nest a second start', () => {
    const fixture = TestBed.createComponent(SendPodcastComponent);
    const component = fixture.componentInstance;
    component.beginBusy();
    component.beginBusy();
    expect(tabBusy.start).toHaveBeenCalledTimes(1);
    component.close();
    expect(tabBusy.stop).toHaveBeenCalledTimes(1);
  });
});

describe('SendPodcastComponent tab busy vs another surface hold', () => {
  let http: HttpTestingController;
  let realTabBusy: TabBusyIndicatorService;
  let dialogClose: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    dialogClose = vi.fn();
    TestBed.configureTestingModule({
      imports: [SendPodcastComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: MatDialogRef, useValue: { close: dialogClose } },
        {
          provide: AuthServiceWrapper,
          useValue: {
            authService: { isAuthenticated$: of(false), getAccessTokenSilently: () => of('token') },
            roles: of([])
          }
        },
        { provide: SubmitSeriesResolveService, useValue: {} }
        // Real TabBusyIndicatorService (providedIn: 'root')
      ]
    });
    http = TestBed.inject(HttpTestingController);
    realTabBusy = TestBed.inject(TabBusyIndicatorService);
  });

  afterEach(() => {
    // Drain any leftover holds from the real service so later specs stay isolated.
    while (realTabBusy.isActive) {
      realTabBusy.stop();
    }
    http.verify();
  });

  const share = {
    url: new URL('https://open.spotify.com/episode/exampleEpisodeId012345'),
    podcastId: undefined,
    podcastName: undefined,
    shareMode: ShareMode.Text
  };

  it('close without beginBusy leaves another surface hold intact', () => {
    realTabBusy.start();
    expect(realTabBusy.isActive).toBe(true);

    const fixture = TestBed.createComponent(SendPodcastComponent);
    fixture.componentInstance.close();

    expect(realTabBusy.isActive).toBe(true);
    expect(dialogClose).toHaveBeenCalled();
  });

  it('endBusy then close leaves another surface hold intact after nested submit', async () => {
    realTabBusy.start();
    expect(realTabBusy.isActive).toBe(true);

    const fixture = TestBed.createComponent(SendPodcastComponent);
    const component = fixture.componentInstance;
    const done = component.submit(share);
    expect(realTabBusy.isActive).toBe(true);

    const req = await vi.waitFor(() => http.expectOne(new URL('/submit', environment.api).toString()));
    req.flush({ episodeId: 'ep-1' }, { status: 200, statusText: 'OK' });
    await done;

    // Submit held then released; the outer (discovery-like) hold must remain.
    expect(realTabBusy.isActive).toBe(true);
    expect(dialogClose).toHaveBeenCalled();
  });
});
