import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { MatDialog, MatDialogRef } from '@angular/material/dialog';
import { Subject, of } from 'rxjs';
import { AuthServiceWrapper } from '../auth-service-wrapper.class';
import { environment } from '../../environments/environment';
import { ShareMode } from '../share-mode.enum';
import { SendPodcastComponent } from './send-podcast.component';
import { SubmitSeriesResolveService } from '../submit-series-resolve.service';
import { AmbiguousIdentityAnswer } from '../ambiguous-identity-dialog/ambiguous-identity-dialog.component';

describe('SendPodcastComponent busy title', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [SendPodcastComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: MatDialogRef, useValue: { close: vi.fn() } },
        {
          provide: AuthServiceWrapper,
          useValue: {
            authService: { isAuthenticated$: of(false), getAccessTokenSilently: () => of('token') },
            roles: of([])
          }
        },
        { provide: SubmitSeriesResolveService, useValue: {} }
      ]
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  const share = {
    url: new URL('https://www.youtube.com/watch?v=abcdefghijk'),
    podcastId: undefined,
    podcastName: undefined,
    shareMode: ShareMode.Text
  };

  function heading(root: HTMLElement): string {
    return root.querySelector('h2')?.textContent?.trim() ?? '';
  }

  it('starts as Sending and updates the same dialog for a film and a news report', async () => {
    const fixture = TestBed.createComponent(SendPodcastComponent);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const dialogRef = TestBed.inject(MatDialogRef);
    expect(heading(root)).toBe('Sending');

    const film = fixture.componentInstance.submit(share);
    const filmReq = await vi.waitFor(() => http.expectOne(new URL('/submit', environment.api).toString()));
    expect(heading(root)).toBe('Sending');
    filmReq.flush(
      { success: { episode: 'Created', podcast: 'None', contentKind: 'Film' } },
      { headers: { 'X-Origin': '1' } }
    );
    await film;
    fixture.detectChanges();
    expect(heading(root)).toBe('Sending Film');

    const news = fixture.componentInstance.submit(share);
    const newsReq = await vi.waitFor(() => http.expectOne(new URL('/submit', environment.api).toString()));
    newsReq.flush(
      { success: { episode: 'Created', podcast: 'None', contentKind: 'NewsReport' } },
      { headers: { 'X-Origin': '1' } }
    );
    await news;
    fixture.detectChanges();
    expect(heading(root)).toBe('Sending News');
    expect(dialogRef.close).toHaveBeenCalledTimes(2);
  });

  it('updates the open dialog from prepare before it is closed', () => {
    const fixture = TestBed.createComponent(SendPodcastComponent);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const component = fixture.componentInstance;
    expect(heading(root)).toBe('Sending');

    component.noteContentKind('Movie');
    fixture.detectChanges();
    expect(heading(root)).toBe('Sending');

    component.noteContentKind('Episode');
    fixture.detectChanges();
    expect(heading(root)).toBe('Sending Podcast');

    component.noteContentKind('TvShowEpisode');
    fixture.detectChanges();
    expect(heading(root)).toBe('Sending TV');
    expect(TestBed.inject(MatDialogRef).close).not.toHaveBeenCalled();
  });

  it('updates the title from an identity classifier while the dialog stays open', async () => {
    const fixture = TestBed.createComponent(SendPodcastComponent);
    const closed = new Subject<AmbiguousIdentityAnswer>();
    const dialog = fixture.debugElement.injector.get(MatDialog);
    vi.spyOn(dialog, 'open').mockReturnValue({ afterClosed: () => closed.asObservable() } as never);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    expect(heading(root)).toBe('Sending');

    const done = fixture.componentInstance.submit(share);
    const probe = await vi.waitFor(() => http.expectOne(new URL('/submit', environment.api).toString()));
    probe.flush({
      identityDecision: { target: 'Film', query: 'Synthetic Title', candidates: [] }
    });
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(heading(root)).toBe('Sending Film');
    });
    expect(TestBed.inject(MatDialogRef).close).not.toHaveBeenCalled();

    closed.next({ decision: 'cancel' });
    closed.complete();
    await done;
    expect(fixture.componentInstance.submitted).toBe(false);
  });
});
