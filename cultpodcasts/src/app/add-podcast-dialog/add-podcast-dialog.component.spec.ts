import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormControl, FormGroup } from '@angular/forms';
import { MATERIAL_ANIMATIONS } from '@angular/material/core';
import { MAT_DIALOG_DATA, MatDialog, MatDialogRef } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { Router } from '@angular/router';
import { ReplaySubject, Subject, of } from 'rxjs';
import { AddPodcastForm } from '../add-podcast-form.interface';
import { environment } from '../../environments/environment';
import { authInterceptor } from '../auth.interceptor';
import { AuthServiceWrapper } from '../auth-service-wrapper.class';
import { CatalogueParentKind } from '../catalogue-parent-kind.enum';
import { ConfirmComponent } from '../confirm/confirm.component';
import { IndexBacklogConfirmDialogComponent } from '../index-backlog-confirm-dialog/index-backlog-confirm-dialog.component';
import { IndexDialogComponent } from '../index-dialog/index-dialog.component';
import { Podcast } from '../podcast.interface';
import { TransferPodcastKindSendComponent } from '../transfer-podcast-kind-send/transfer-podcast-kind-send.component';
import { AddPodcastDialogComponent } from './add-podcast-dialog.component';

describe('AddPodcastDialogComponent', () => {
  let dialogOpen: ReturnType<typeof vi.fn>;
  let close: ReturnType<typeof vi.fn>;
  let snackOpen: ReturnType<typeof vi.fn>;
  let snackAction: Subject<void>;
  let roles: ReplaySubject<string[]>;
  const podcastId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

  beforeEach(async () => {
    dialogOpen = vi.fn(() => ({ afterClosed: () => of(undefined) }));
    close = vi.fn();
    snackAction = new Subject<void>();
    snackOpen = vi.fn(() => ({ onAction: () => snackAction.asObservable() }));
    roles = new ReplaySubject<string[]>(1);
    roles.next(['Curator', 'Admin']);
    await TestBed.configureTestingModule({
      imports: [AddPodcastDialogComponent],
      providers: [
        provideZonelessChangeDetection(),
        { provide: MATERIAL_ANIMATIONS, useValue: { animationsDisabled: true } },
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        {
          provide: MAT_DIALOG_DATA,
          useValue: { podcastName: 'Clothesline Desk', podcastId }
        },
        { provide: MatDialogRef, useValue: { close } },
        { provide: MatSnackBar, useValue: { open: snackOpen } },
        {
          provide: AuthServiceWrapper,
          useValue: { authService: { getAccessTokenSilently: () => of('test-token') }, roles }
        }
      ]
    })
      .overrideProvider(MatDialog, {
        useValue: {
          open: (...args: unknown[]) => (dialogOpen as unknown as (...a: unknown[]) => unknown)(...args)
        }
      })
      .compileComponents();
  });

  it('indexBacklog (admin) confirms the count first, then opens IndexDialog for the create-time podcast name', () => {
    dialogOpen
      .mockReturnValueOnce({ afterClosed: () => of({ requirePreview: false }) })
      .mockReturnValueOnce({ afterClosed: () => of({ updated: true, episodeIds: ['p/1', 'p/2'] }) });
    const sut = TestBed.createComponent(AddPodcastDialogComponent).componentInstance;

    sut.indexBacklog();

    expect(dialogOpen.mock.calls[0][0]).toBe(IndexBacklogConfirmDialogComponent);
    expect(dialogOpen.mock.calls[0][1].data).toEqual({ podcastName: 'Clothesline Desk' });
    expect(dialogOpen.mock.calls[1][0]).toBe(IndexDialogComponent);
    expect(dialogOpen.mock.calls[1][1]).toEqual(
      expect.objectContaining({ data: { kind: 'podcast', name: 'Clothesline Desk', backlog: true } })
    );
  });

  it('indexBacklog offers Review after the index and opens the updated episodes from it', () => {
    dialogOpen
      .mockReturnValueOnce({ afterClosed: () => of({ requirePreview: false }) })
      .mockReturnValueOnce({ afterClosed: () => of({ updated: true, episodeIds: ['p/1', 'p/2'] }) });
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    const sut = TestBed.createComponent(AddPodcastDialogComponent).componentInstance;

    sut.indexBacklog();
    expect(snackOpen).toHaveBeenCalledWith(
      'Podcast Indexed. 2 episodes updated',
      'Review',
      { duration: 10000 }
    );
    snackAction.next();

    expect(navigate).toHaveBeenCalledWith(['/episodes', JSON.stringify(['p/1', 'p/2'])]);
  });

  it('indexBacklog does nothing more when the admin cancels the confirmation', () => {
    dialogOpen.mockReturnValueOnce({ afterClosed: () => of(undefined) });
    const sut = TestBed.createComponent(AddPodcastDialogComponent).componentInstance;

    sut.indexBacklog();

    expect(dialogOpen).toHaveBeenCalledTimes(1);
    expect(snackOpen).not.toHaveBeenCalled();
  });

  it('indexBacklog does nothing for a curator who is not an admin', () => {
    roles.next(['Curator']);
    const sut = TestBed.createComponent(AddPodcastDialogComponent).componentInstance;

    sut.indexBacklog();

    expect(sut.isAdmin()).toBe(false);
    expect(dialogOpen).not.toHaveBeenCalled();
  });

  it('indexBacklog keeps IndexDialog on persisted name when form rename is dirty', () => {
    dialogOpen
      .mockReturnValueOnce({ afterClosed: () => of({ requirePreview: false }) })
      .mockReturnValueOnce({ afterClosed: () => of(undefined) });
    const sut = TestBed.createComponent(AddPodcastDialogComponent).componentInstance;
    sut.originalPodcast = { name: 'Clothesline Desk' } as Podcast;
    sut.form.set(new FormGroup({
      podcastName: new FormControl('Unsaved Rename', { nonNullable: true })
    }) as unknown as FormGroup<AddPodcastForm>);

    sut.indexBacklog();

    expect(dialogOpen.mock.calls[0][1].data).toEqual({ podcastName: 'Clothesline Desk' });
    expect(dialogOpen.mock.calls[1][1]).toEqual(
      expect.objectContaining({ data: { kind: 'podcast', name: 'Clothesline Desk', backlog: true } })
    );
  });
  it('transferKind confirms then opens TransferPodcastKindSend and closes transferred', async () => {
    const submit = vi.fn();
    dialogOpen
      .mockReturnValueOnce({ afterClosed: () => of({ result: true }) })
      .mockReturnValueOnce({
        componentInstance: { submit },
        afterClosed: () =>
          of({
            transferred: true,
            targetKind: CatalogueParentKind.NewsOrganisation,
            response: { failureIndexingPlayables: false }
          })
      });

    const sut = TestBed.createComponent(AddPodcastDialogComponent).componentInstance;
    sut.transferTarget.set(CatalogueParentKind.NewsOrganisation);

    await sut.transferKind();

    expect(dialogOpen.mock.calls[0][0]).toBe(ConfirmComponent);
    expect(dialogOpen.mock.calls[1][0]).toBe(TransferPodcastKindSendComponent);
    expect(submit).toHaveBeenCalledWith(podcastId, CatalogueParentKind.NewsOrganisation);
    expect(close).toHaveBeenCalledWith({
      transferred: true,
      targetKind: CatalogueParentKind.NewsOrganisation,
      response: { failureIndexingPlayables: false }
    });
  });

  it('transferKind does nothing when the curator cancels confirm', async () => {
    dialogOpen.mockReturnValue({ afterClosed: () => of({ result: false }) });
    const sut = TestBed.createComponent(AddPodcastDialogComponent).componentInstance;
    sut.transferTarget.set(CatalogueParentKind.TvShow);

    await sut.transferKind();

    expect(dialogOpen).toHaveBeenCalledTimes(1);
    expect(close).not.toHaveBeenCalled();
  });

  describe('social handle validation (website#791)', () => {
    async function open() {
      const fixture = TestBed.createComponent(AddPodcastDialogComponent);
      fixture.detectChanges();
      const http = TestBed.inject(HttpTestingController);
      const expectSoon = async (path: string) => {
        const url = new URL(path, environment.api).toString();
        for (let i = 0; i < 20; i++) {
          const hits = http.match(url);
          if (hits.length === 1) {
            return hits[0];
          }
          await Promise.resolve();
        }
        return http.expectOne(url);
      };
      (await expectSoon(`/podcast/${podcastId}`)).flush({
        id: podcastId, name: 'Clothesline Desk', removed: false, indexAllEpisodes: false, bypassShortEpisodeChecking: false,
        spotifyId: '', bbcSoundsBrandPid: '', youTubePublicationDelay: '', skipEnrichingFromYouTube: false,
        twitterHandle: '', blueskyHandle: '', titleRegex: '', descriptionRegex: '', episodeMatchRegex: '',
        episodeIncludeTitleRegex: '', defaultSubject: null, ignoreAllEpisodes: false, youTubeChannelId: '', youTubePlaylistId: ''
      });
      (await expectSoon('/subjects')).flush([{ name: 'Arts' }]);
      (await expectSoon('/languages')).flush({ en: 'English' });
      for (let i = 0; i < 15; i++) {
        await Promise.resolve();
      }
      fixture.componentInstance.selectedTabIndex.set(3);
      fixture.detectChanges();
      for (let i = 0; i < 15; i++) {
        await Promise.resolve();
      }
      fixture.detectChanges();
      const host = fixture.nativeElement as HTMLElement;
      const submitButton = () => Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find((b) => b.textContent?.trim() === 'Submit')!;
      const type = async (placeholderStart: string, text: string) => {
        const field = host.querySelector<HTMLInputElement>(`input[placeholder^="${placeholderStart}"]`)!;
        field.value = text;
        field.dispatchEvent(new Event('input'));
        field.dispatchEvent(new Event('blur'));
        fixture.detectChanges();
        for (let i = 0; i < 15; i++) {
          await Promise.resolve();
        }
        fixture.detectChanges();
      };
      return { fixture, host, submitButton, type };
    }

    it('add-podcast dialog: opened with no name, the form takes the loaded podcast name, so a save sends no rename', async () => {
      TestBed.inject<{ podcastName?: string }>(MAT_DIALOG_DATA).podcastName = undefined;
      const { fixture } = await open();

      expect(fixture.componentInstance.form()!.controls.podcastName.value).toBe('Clothesline Desk');
      await fixture.componentInstance.onSubmit();
      expect(close).toHaveBeenCalledWith({ noChange: true });
    });

    it('add-podcast dialog: a bare no-dot Bluesky name disables Submit and shows the error on the field; a dotted handle enables it and submits @name.bsky.social', async () => {
      const submit = vi.fn();
      dialogOpen.mockReturnValue({ componentInstance: { submit }, afterClosed: () => of({ updated: false }) });
      const { fixture, host, submitButton, type } = await open();

      for (const bare of ['name', '@name']) {
        await type('@handle.bsky.social', bare);
        expect(submitButton().disabled, bare).toBe(true);
        expect(host.querySelector('#bluesky-handle-error')?.textContent, bare).toContain('@name');
        expect(host.querySelector('#bluesky-handle-error')?.getAttribute('role')).toBe('alert');
      }
      await type('@handle.bsky.social', 'name.bsky.social');
      expect(submitButton().disabled).toBe(false);
      expect(host.querySelector('#bluesky-handle-error')).toBeNull();
      await fixture.componentInstance.onSubmit();
      expect(submit).toHaveBeenCalledWith(podcastId, { blueskyHandle: '@name.bsky.social' });
    });

    it('add-podcast dialog: an invalid Twitter name or reserved page URL disables Submit and shows the error on the field; a valid name enables it', async () => {
      const { host, submitButton, type } = await open();

      for (const bad of ['not-valid', 'https://twitter.com/intent/tweet', 'x.com/home']) {
        await type('@handle1', bad);
        expect(submitButton().disabled, bad).toBe(true);
        expect(host.querySelector('#twitter-handle-error')?.getAttribute('role'), bad).toBe('alert');
      }
      await type('@handle1', 'valid_name');
      expect(submitButton().disabled).toBe(false);
      expect(host.querySelector('#twitter-handle-error')).toBeNull();
    });
  });
});
