import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { FormGroup } from '@angular/forms';
import { TestBed } from '@angular/core/testing';
import { MATERIAL_ANIMATIONS } from '@angular/material/core';
import { MAT_DIALOG_DATA, MatDialog, MatDialogRef } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { Router } from '@angular/router';
import { ReplaySubject, Subject, of } from 'rxjs';
import { environment } from '../../environments/environment';
import { authInterceptor } from '../auth.interceptor';
import { AuthServiceWrapper } from '../auth-service-wrapper.class';
import { CurationSubmitService } from '../curation-submit.service';
import { EditPodcastForm } from '../edit-podcast-form.interface';
import { EditPodcastPost } from '../edit-podcast-post.interface';
import {
  BBC_SOUNDS_BRAND_PID_CONFIRM_QUESTION,
  BBC_SOUNDS_BRAND_PID_CONFIRM_TITLE,
  BBC_SOUNDS_BRAND_PID_RESOLVE_FAILURE
} from '../bbc-sounds-brand-pid-ux';
import { ConfirmComponent } from '../confirm/confirm.component';
import { EditPodcastSendComponent } from '../edit-podcast-send/edit-podcast-send.component';
import { IndexBacklogConfirmDialogComponent } from '../index-backlog-confirm-dialog/index-backlog-confirm-dialog.component';
import { IndexDialogComponent } from '../index-dialog/index-dialog.component';
import { Podcast } from '../podcast.interface';
import { PODCAST_DETAILS_TAB_INDEX, PODCAST_META_TAB_INDEX } from '../podcast-form.util';
import { EditPodcastDialogComponent } from './edit-podcast-dialog.component';

type Internals = {
  form(): FormGroup<EditPodcastForm> | undefined;
  originalPodcast: Podcast | undefined;
  podcastId: string | undefined;
  podcastName: string;
  conflict(): boolean;
  isInError(): boolean;
  isLoading(): boolean;
  indexBacklog(): void;
  isAdmin(): boolean;
  onRemovedFlagChange(): void;
  onSubmit(): void | Promise<void>;
  resolveBbcSoundsBrandPidFromField(): void;
  hasBbcSoundsEpisode(): boolean;
  selectedTabIndex: { (): number; set(index: number): void };
  additionalYouTubeChannels: { (): { youTubeChannelId: string; youTubePlaylistId: string }[]; set(rows: { youTubeChannelId: string; youTubePlaylistId: string }[]): void };
  additionalChannelsError(): string | null;
  addAdditionalYouTubeChannel(): void;
  setAdditionalYouTubeChannel(index: number, value: string): void;
  setAdditionalYouTubePlaylist(index: number, value: string): void;
  removeAdditionalYouTubeChannel(index: number): void;
};

/** Polls for one request to `url`; match() removes what it returns, so keep the first hit. */
async function expectSoon(url: string) {
  const http = TestBed.inject(HttpTestingController);
  for (let i = 0; i < 20; i++) {
    const hits = http.match(url);
    if (hits.length === 1) {
      return hits[0];
    }
    await Promise.resolve();
  }
  return http.expectOne(url);
}

async function settle() {
  for (let i = 0; i < 15; i++) {
    await Promise.resolve();
  }
}

function syntheticPodcast(overrides: Partial<Podcast> & { id: string; name: string }): Podcast {
  return {
    removed: false,
    indexAllEpisodes: false,
    bypassShortEpisodeChecking: false,
    spotifyId: '',
    bbcSoundsBrandPid: '',
    youTubePublicationDelay: '',
    skipEnrichingFromYouTube: false,
    twitterHandle: '',
    blueskyHandle: '',
    titleRegex: '',
    descriptionRegex: '',
    episodeMatchRegex: '',
    episodeIncludeTitleRegex: '',
    defaultSubject: null,
    ignoreAllEpisodes: false,
    youTubeChannelId: '',
    youTubePlaylistId: '',
    ...overrides
  };
}

describe('EditPodcastDialogComponent', () => {
  let close: ReturnType<typeof vi.fn>;
  let dialogOpen: ReturnType<typeof vi.fn>;
  let snackOpen: ReturnType<typeof vi.fn>;
  let snackAction: Subject<void>;
  let roles: ReplaySubject<string[]>;
  const podcastName = 'Nightly Desk';
  const getUrl = new URL(`/podcast/${encodeURIComponent(podcastName)}`, environment.api).toString();
  const subjectsUrl = new URL('/subjects', environment.api).toString();
  const languagesUrl = new URL('/languages', environment.api).toString();

  beforeEach(async () => {
    close = vi.fn();
    dialogOpen = vi.fn(() => ({ afterClosed: () => of(undefined) }));
    snackAction = new Subject<void>();
    snackOpen = vi.fn(() => ({ onAction: () => snackAction.asObservable() }));
    roles = new ReplaySubject<string[]>(1);
    roles.next(['Curator', 'Admin']);
    await TestBed.configureTestingModule({
      imports: [EditPodcastDialogComponent],
      providers: [
        provideZonelessChangeDetection(),
        { provide: MATERIAL_ANIMATIONS, useValue: { animationsDisabled: true } },
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        { provide: MAT_DIALOG_DATA, useValue: { podcastName } },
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

  afterEach(() => TestBed.inject(HttpTestingController).verify());

  function create(): Internals {
    const fixture = TestBed.createComponent(EditPodcastDialogComponent);
    fixture.detectChanges();
    return fixture.componentInstance as unknown as Internals;
  }

  it('indexBacklog (admin) confirms the count first, then opens IndexDialog for the podcast name', () => {
    dialogOpen
      .mockReturnValueOnce({ afterClosed: () => of({ requirePreview: false }) })
      .mockReturnValueOnce({ afterClosed: () => of({ updated: true, episodeIds: ['p/e'] }) });
    const fixture = TestBed.createComponent(EditPodcastDialogComponent);
    const sut = fixture.componentInstance;
    sut.podcastName = 'Clothesline Desk';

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
      .mockReturnValueOnce({ afterClosed: () => of({ updated: true, episodeIds: ['p/e'] }) });
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    const sut = TestBed.createComponent(EditPodcastDialogComponent).componentInstance;
    sut.podcastName = 'Clothesline Desk';

    sut.indexBacklog();
    expect(snackOpen).toHaveBeenCalledWith(
      'Podcast Indexed. 1 episode updated',
      'Review',
      { duration: 10000 }
    );
    expect(navigate).not.toHaveBeenCalled();
    snackAction.next();

    expect(navigate).toHaveBeenCalledWith(['/episodes', JSON.stringify(['p/e'])]);
  });

  it('indexBacklog does nothing more when the admin cancels the confirmation', () => {
    dialogOpen.mockReturnValueOnce({ afterClosed: () => of(false) });
    const sut = TestBed.createComponent(EditPodcastDialogComponent).componentInstance;
    sut.podcastName = 'Clothesline Desk';

    sut.indexBacklog();

    expect(dialogOpen).toHaveBeenCalledTimes(1);
    expect(snackOpen).not.toHaveBeenCalled();
  });

  it('indexBacklog does nothing for a curator who is not an admin', () => {
    roles.next(['Curator']);
    const sut = TestBed.createComponent(EditPodcastDialogComponent).componentInstance as unknown as Internals;
    sut.podcastName = 'Clothesline Desk';

    sut.indexBacklog();

    expect(sut.isAdmin()).toBe(false);
    expect(dialogOpen).not.toHaveBeenCalled();
  });

  describe('Index backlog now button', () => {
    async function openFlagsTab(): Promise<HTMLElement> {
      const fixture = TestBed.createComponent(EditPodcastDialogComponent);
      fixture.detectChanges();
      (await expectSoon(getUrl)).flush(syntheticPodcast({ id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', name: podcastName }));
      (await expectSoon(subjectsUrl)).flush([{ name: 'Arts' }]);
      (await expectSoon(languagesUrl)).flush({ en: 'English' });
      await settle();
      (fixture.componentInstance as unknown as Internals).selectedTabIndex.set(1);
      fixture.detectChanges();
      await settle();
      fixture.detectChanges();
      return fixture.nativeElement as HTMLElement;
    }

    it('is shown to an admin', async () => {
      const host = await openFlagsTab();

      expect(host.querySelector('button.index-backlog')).not.toBeNull();
    });

    it('is hidden from a curator who is not an admin', async () => {
      roles.next(['Curator']);

      const host = await openFlagsTab();

      expect(host.querySelector('.flags')).not.toBeNull();
      expect(host.querySelector('button.index-backlog')).toBeNull();
    });
  });

  describe('Bluesky handle validation (website#791)', () => {
    it('podcast dialog: a bare no-dot Bluesky name disables Submit and shows the error on the field; a dotted handle re-enables it and PATCHes @name.bsky.social', async () => {
      const submit = vi.fn();
      dialogOpen.mockReturnValue({ componentInstance: { submit }, afterClosed: () => of({ updated: true, response: {} }) });
      const fixture = TestBed.createComponent(EditPodcastDialogComponent);
      fixture.detectChanges();
      (await expectSoon(getUrl)).flush(syntheticPodcast({ id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', name: podcastName }));
      (await expectSoon(subjectsUrl)).flush([{ name: 'Arts' }]);
      (await expectSoon(languagesUrl)).flush({ en: 'English' });
      await settle();
      const sut = fixture.componentInstance as unknown as Internals;
      const host = fixture.nativeElement as HTMLElement;
      sut.selectedTabIndex.set(3);
      fixture.detectChanges();
      await settle();
      fixture.detectChanges();
      const submitButton = () => Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find((b) => b.textContent?.trim() === 'Submit')!;
      const field = () => host.querySelector<HTMLInputElement>('input[placeholder^="@handle.bsky.social"]')!;
      const type = async (text: string) => {
        field().value = text;
        field().dispatchEvent(new Event('input'));
        field().dispatchEvent(new Event('blur'));
        fixture.detectChanges();
        await settle();
        fixture.detectChanges();
      };

      for (const bare of ['name', '@name']) {
        await type(bare);
        expect(submitButton().disabled, bare).toBe(true);
        expect(host.querySelector('#bluesky-handle-error')?.textContent, bare).toContain('@name');
        expect(host.querySelector('#bluesky-handle-error')?.getAttribute('role')).toBe('alert');
      }
      await type('name.bsky.social');
      expect(submitButton().disabled).toBe(false);
      expect(host.querySelector('#bluesky-handle-error')).toBeNull();
      await sut.onSubmit();
      expect(submit).toHaveBeenCalledWith('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', { blueskyHandle: '@name.bsky.social' });
      await type('my.domain.com');
      expect(submitButton().disabled).toBe(false);
    });

    it('podcast dialog: an invalid Twitter name disables Submit and shows the error on the field; a valid name re-enables it', async () => {
      const fixture = TestBed.createComponent(EditPodcastDialogComponent);
      fixture.detectChanges();
      (await expectSoon(getUrl)).flush(syntheticPodcast({ id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', name: podcastName }));
      (await expectSoon(subjectsUrl)).flush([{ name: 'Arts' }]);
      (await expectSoon(languagesUrl)).flush({ en: 'English' });
      await settle();
      (fixture.componentInstance as unknown as Internals).selectedTabIndex.set(3);
      fixture.detectChanges();
      await settle();
      fixture.detectChanges();
      const host = fixture.nativeElement as HTMLElement;
      const submitButton = () => Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find((b) => b.textContent?.trim() === 'Submit')!;
      const field = () => host.querySelector<HTMLInputElement>('input[placeholder="@handle1 @handle2"]')!;
      const type = async (text: string) => {
        field().value = text;
        field().dispatchEvent(new Event('input'));
        field().dispatchEvent(new Event('blur'));
        fixture.detectChanges();
        await settle();
        fixture.detectChanges();
      };

      await type('not-valid');
      expect(submitButton().disabled).toBe(true);
      expect(host.querySelector('#twitter-handle-error')?.textContent).toContain('@not-valid');

      await type('valid_name');
      expect(submitButton().disabled).toBe(false);
      expect(host.querySelector('#twitter-handle-error')).toBeNull();
    });
  });

  describe('Index removed checkbox (RPP #1606)', () => {
    async function openFlagsTab(overrides: Partial<Podcast> = {}): Promise<{
      host: HTMLElement;
      sut: Internals;
      fixture: ReturnType<typeof TestBed.createComponent<EditPodcastDialogComponent>>;
    }> {
      const fixture = TestBed.createComponent(EditPodcastDialogComponent);
      fixture.detectChanges();
      (await expectSoon(getUrl)).flush(syntheticPodcast({
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        name: podcastName,
        removed: true,
        indexRemoved: true,
        ...overrides
      }));
      (await expectSoon(subjectsUrl)).flush([{ name: 'Arts' }]);
      (await expectSoon(languagesUrl)).flush({ en: 'English' });
      await settle();
      const sut = fixture.componentInstance as unknown as Internals;
      sut.selectedTabIndex.set(1);
      fixture.detectChanges();
      await settle();
      fixture.detectChanges();
      return { host: fixture.nativeElement as HTMLElement, sut, fixture };
    }

    it('is shown enabled to an admin when the podcast is Removed and binds the loaded value', async () => {
      const { host, sut } = await openFlagsTab();

      expect(host.textContent).toContain('Index removed');
      expect(sut.form()?.controls.indexRemoved.disabled).toBe(false);
      expect(sut.form()?.controls.indexRemoved.value).toBe(true);
    });

    it('stays visible but disabled when the podcast is not Removed (Admin, no layout shift)', async () => {
      const { host, sut } = await openFlagsTab({ removed: false, indexRemoved: false });

      expect(host.querySelector('.flags')).not.toBeNull();
      expect(host.textContent).toContain('Index removed');
      expect(sut.form()?.controls.indexRemoved.disabled).toBe(true);
    });

    it('is hidden from a curator who is not an admin', async () => {
      roles.next(['Curator']);

      const { host } = await openFlagsTab();

      expect(host.querySelector('.flags')).not.toBeNull();
      expect(host.textContent).not.toContain('Index removed');
    });

    it('clears and disables indexRemoved when Removed is unchecked', async () => {
      const { host, sut, fixture } = await openFlagsTab();

      sut.form()!.controls.removed.setValue(false);
      sut.onRemovedFlagChange();
      fixture.detectChanges();

      expect(sut.form()?.controls.indexRemoved.value).toBe(false);
      expect(sut.form()?.controls.indexRemoved.disabled).toBe(true);
      expect(host.textContent).toContain('Index removed');
    });

    it('PATCHes indexRemoved true when toggled on, and false when cleared', async () => {
      const podcastId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
      const patchUrl = new URL(`/podcast/${podcastId}`, environment.api).toString();
      dialogOpen.mockImplementation(() => {
        const curation = TestBed.inject(CurationSubmitService);
        return {
          componentInstance: {
            submit(id: string, changes: EditPodcastPost) {
              curation.patchPodcast(id, changes).subscribe();
            }
          },
          afterClosed: () => of({ updated: true })
        };
      });

      async function loadToggleAndSubmit(
        loaded: boolean | null,
        next: boolean
      ): Promise<void> {
        const fixture = TestBed.createComponent(EditPodcastDialogComponent);
        fixture.detectChanges();
        (await expectSoon(getUrl)).flush(
          syntheticPodcast({
            id: podcastId,
            name: podcastName,
            removed: true,
            indexRemoved: loaded
          })
        );
        (await expectSoon(subjectsUrl)).flush([{ name: 'Arts' }]);
        (await expectSoon(languagesUrl)).flush({ en: 'English' });
        await settle();
        const sut = fixture.componentInstance as unknown as Internals;
        sut.form()!.controls.indexRemoved.setValue(next);
        sut.onSubmit();
      }

      await loadToggleAndSubmit(null, true);
      const onReq = await expectSoon(patchUrl);
      expect(onReq.request.body).toEqual({ indexRemoved: true });
      onReq.flush(null, { status: 202, statusText: 'Accepted' });

      await loadToggleAndSubmit(true, false);
      const clearReq = await expectSoon(patchUrl);
      expect(clearReq.request.body).toEqual({ indexRemoved: false });
      clearReq.flush(null, { status: 202, statusText: 'Accepted' });
    });
  });
  describe('Podcast carries films checkbox (RPP #1872)', () => {
    const podcastId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const patchUrl = new URL(`/podcast/${podcastId}`, environment.api).toString();

    async function load(overrides: Partial<Podcast> = {}) {
      const fixture = TestBed.createComponent(EditPodcastDialogComponent);
      fixture.detectChanges();
      (await expectSoon(getUrl)).flush(syntheticPodcast({ id: podcastId, name: podcastName, ...overrides }));
      (await expectSoon(subjectsUrl)).flush([{ name: 'Arts' }]);
      (await expectSoon(languagesUrl)).flush({ en: 'English' });
      await settle();
      return { fixture, sut: fixture.componentInstance as unknown as Internals };
    }

    function patchThroughCuration() {
      dialogOpen.mockImplementation(() => {
        const curation = TestBed.inject(CurationSubmitService);
        return {
          componentInstance: {
            submit(id: string, changes: EditPodcastPost) {
              curation.patchPodcast(id, changes).subscribe();
            }
          },
          afterClosed: () => of({ updated: true })
        };
      });
    }

    it('shows the flag with its hint on the Flags tab and binds the loaded value', async () => {
      const { fixture, sut } = await load({ carriesFilms: true });
      sut.selectedTabIndex.set(1);
      fixture.detectChanges();
      await settle();
      fixture.detectChanges();

      const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
      expect(text).toContain('Podcast carries films');
      expect(text).toContain('Discovery offers an existing film on an exact title match for results from this podcast (suggestion only)');
      expect(sut.form()?.controls.carriesFilms.value).toBe(true);
    });

    it('associates the hint with the checkbox input through aria-describedby', async () => {
      const { fixture, sut } = await load();
      sut.selectedTabIndex.set(1);
      fixture.detectChanges();
      await settle();
      fixture.detectChanges();

      const host = fixture.nativeElement as HTMLElement;
      const hint = host.querySelector('#carries-films-hint');
      expect(hint?.textContent).toContain('Discovery offers an existing film');
      const input = Array.from(host.querySelectorAll('mat-checkbox'))
        .find(c => c.textContent?.includes('Podcast carries films'))
        ?.querySelector('input');
      expect(input?.getAttribute('aria-describedby')).toBe('carries-films-hint');
    });

    it('treats an absent carriesFilms as off', async () => {
      const { sut } = await load();
      expect(sut.form()?.controls.carriesFilms.value).toBe(false);
    });

    it('PATCHes carriesFilms true when toggled on', async () => {
      patchThroughCuration();
      const { sut } = await load();
      sut.form()!.controls.carriesFilms.setValue(true);
      sut.onSubmit();

      const req = await expectSoon(patchUrl);
      expect(req.request.body).toEqual({ carriesFilms: true });
      req.flush(null, { status: 202, statusText: 'Accepted' });
    });

    it('PATCHes carriesFilms false (clears) when toggled off', async () => {
      patchThroughCuration();
      const { sut } = await load({ carriesFilms: true });
      sut.form()!.controls.carriesFilms.setValue(false);
      sut.onSubmit();

      const req = await expectSoon(patchUrl);
      expect(req.request.body).toEqual({ carriesFilms: false });
      req.flush(null, { status: 202, statusText: 'Accepted' });
    });
  });

  describe('additional YouTube channels (RPP #1615)', () => {
    const podcastId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const main = 'UCsyntheticChannel000001';
    const extraA = 'UCsyntheticChannel000002';
    const extraB = 'UCsyntheticChannel000003';
    const playlistB = 'PLsyntheticPlaylist00000001';

    async function open(overrides: Partial<Podcast> = {}): Promise<{
      fixture: ReturnType<typeof TestBed.createComponent<EditPodcastDialogComponent>>;
      host: HTMLElement;
      sut: Internals;
    }> {
      const fixture = TestBed.createComponent(EditPodcastDialogComponent);
      fixture.detectChanges();
      (await expectSoon(getUrl)).flush(
        syntheticPodcast({
          id: podcastId,
          name: podcastName,
          youTubeChannelId: main,
          ...overrides
        })
      );
      (await expectSoon(subjectsUrl)).flush([{ name: 'Arts' }]);
      (await expectSoon(languagesUrl)).flush({ en: 'English' });
      await settle();
      fixture.detectChanges();
      await settle();
      return {
        fixture,
        host: fixture.nativeElement as HTMLElement,
        sut: fixture.componentInstance as unknown as Internals
      };
    }

    function mockSendSubmit(): ReturnType<typeof vi.fn> {
      const submit = vi.fn();
      dialogOpen.mockReturnValue({
        componentInstance: { submit },
        afterClosed: () => of({ updated: true, response: {} })
      });
      return submit;
    }

    function channelInputs(host: HTMLElement): HTMLInputElement[] {
      return Array.from(host.querySelectorAll<HTMLInputElement>('input[name^="additionalYouTubeChannelId"]'));
    }

    it('Add then Submit PATCHes the whole list as additionalYouTubeChannels (list replaces)', async () => {
      const submit = mockSendSubmit();
      const { fixture, host, sut } = await open({ additionalYouTubeChannelIds: [extraA] });
      host.querySelector<HTMLButtonElement>('button.add-additional-channel')!.click();
      fixture.detectChanges();
      expect(sut.additionalYouTubeChannels()).toEqual([
        { youTubeChannelId: extraA, youTubePlaylistId: '' },
        { youTubeChannelId: '', youTubePlaylistId: '' }
      ]);
      sut.setAdditionalYouTubeChannel(1, ` ${extraB} `);
      sut.setAdditionalYouTubePlaylist(1, ` ${playlistB} `);
      await sut.onSubmit();
      expect(dialogOpen.mock.calls.some((c) => c[0] === EditPodcastSendComponent)).toBe(true);
      expect(submit).toHaveBeenCalledWith(podcastId, {
        additionalYouTubeChannels: [
          { youTubeChannelId: extraA },
          { youTubeChannelId: extraB, youTubePlaylistId: playlistB }
        ]
      });
    });

    it('blocks Submit on an invalid additional channel and selects Details', async () => {
      const submit = mockSendSubmit();
      const { fixture, sut } = await open({ additionalYouTubeChannels: [] });
      sut.selectedTabIndex.set(PODCAST_META_TAB_INDEX);
      sut.addAdditionalYouTubeChannel();
      sut.setAdditionalYouTubeChannel(0, '@deskarchive');
      await sut.onSubmit();
      expect(submit).not.toHaveBeenCalled();
      expect(dialogOpen.mock.calls.some((c) => c[0] === EditPodcastSendComponent)).toBe(false);
      expect(sut.additionalChannelsError()).toContain("'@deskarchive' is not a YouTube channel id");
      expect(sut.selectedTabIndex()).toBe(PODCAST_DETAILS_TAB_INDEX);
      fixture.detectChanges();
      expect((fixture.nativeElement as HTMLElement).querySelector('#additional-youtube-channels-error')?.textContent)
        .toContain("'@deskarchive' is not a YouTube channel id");
    });

    it('removing every channel sends [] (clears)', async () => {
      const submit = mockSendSubmit();
      const { host, sut } = await open({ additionalYouTubeChannelIds: [extraA] });
      host.querySelector<HTMLButtonElement>('[aria-label="Remove additional YouTube channel 1"]')!.click();
      expect(sut.additionalYouTubeChannels()).toEqual([]);
      await sut.onSubmit();
      expect(submit).toHaveBeenCalledWith(podcastId, { additionalYouTubeChannels: [] });
    });

    it('Add YouTube channel focuses the new row once it renders', async () => {
      const { fixture, host } = await open({ additionalYouTubeChannelIds: [extraA] });
      host.querySelector<HTMLButtonElement>('button.add-additional-channel')!.click();
      await fixture.whenStable();
      await settle();
      expect(channelInputs(host).map((input) => input.name)).toEqual([
        'additionalYouTubeChannelId0',
        'additionalYouTubeChannelId1'
      ]);
      expect((document.activeElement as HTMLInputElement | null)?.name).toBe('additionalYouTubeChannelId1');
    });
  });

  describe('BBC Sounds brand PID (#1605)', () => {
    async function openDetails(overrides: Partial<Podcast> = {}): Promise<{
      fixture: ReturnType<typeof TestBed.createComponent<EditPodcastDialogComponent>>;
      host: HTMLElement;
      sut: Internals;
    }> {
      const fixture = TestBed.createComponent(EditPodcastDialogComponent);
      fixture.detectChanges();
      (await expectSoon(getUrl)).flush(
        syntheticPodcast({
          id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
          name: podcastName,
          ...overrides
        })
      );
      (await expectSoon(subjectsUrl)).flush([{ name: 'Arts' }]);
      (await expectSoon(languagesUrl)).flush({ en: 'English' });
      await settle();
      fixture.detectChanges();
      await settle();
      return {
        fixture,
        host: fixture.nativeElement as HTMLElement,
        sut: fixture.componentInstance as unknown as Internals
      };
    }

    it('is shown to a curator who is not an admin, because podcast PATCH is curate-gated', async () => {
      roles.next(['Curator']);

      const { host } = await openDetails({ bbcSoundsBrandPid: 'm000psj8' });

      const input = host.querySelector('#bbc-sounds-brand-pid-hint')
        ?.closest('mat-form-field')
        ?.querySelector('input') as HTMLInputElement | null;
      expect(input).not.toBeNull();
      expect(input!.value).toBe('m000psj8');
    });

    it('PATCHes bbcSoundsBrandPid when the curator changes the programme PID', async () => {
      const submit = vi.fn();
      dialogOpen.mockReturnValue({
        componentInstance: { submit },
        afterClosed: () => of({ updated: true, response: {} })
      });
      const { sut } = await openDetails({ bbcSoundsBrandPid: '', hasBbcSoundsEpisode: true });

      sut.form()!.controls.bbcSoundsBrandPid.setValue('m000psj8');
      await sut.onSubmit();

      expect(dialogOpen.mock.calls[0][0]).toBe(EditPodcastSendComponent);
      expect(submit).toHaveBeenCalledWith(
        'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        { bbcSoundsBrandPid: 'm000psj8' }
      );
    });

    it('offers Resolve when hasBbcSoundsEpisode and fills the PID from a brand URL', async () => {
      const { host, sut } = await openDetails({
        bbcSoundsBrandPid: '',
        hasBbcSoundsEpisode: true
      });

      expect(sut.hasBbcSoundsEpisode()).toBe(true);
      expect(host.querySelector('button[aria-label="Resolve BBC Sounds brand PID from URL"]')).not.toBeNull();
      const input = host.querySelector('#bbc-sounds-brand-pid-hint')
        ?.closest('mat-form-field')
        ?.querySelector('input') as HTMLInputElement | null;
      expect(input?.getAttribute('placeholder')).toBe('PID or BBC brand / RSS / play URL');

      sut.form()!.controls.bbcSoundsBrandPid.setValue('https://www.bbc.co.uk/sounds/brand/m000psj8');
      sut.resolveBbcSoundsBrandPidFromField();
      expect(sut.form()!.controls.bbcSoundsBrandPid.value).toBe('m000psj8');
    });

    it('hides Resolve when there is no Sounds evidence', async () => {
      const { host, sut } = await openDetails({ bbcSoundsBrandPid: '', hasBbcSoundsEpisode: false });

      expect(sut.hasBbcSoundsEpisode()).toBe(false);
      expect(host.querySelector('button[aria-label="Resolve BBC Sounds brand PID from URL"]')).toBeNull();
      const input = host.querySelector('#bbc-sounds-brand-pid-hint')
        ?.closest('mat-form-field')
        ?.querySelector('input') as HTMLInputElement | null;
      expect(input?.getAttribute('placeholder')).toBe('Programme PID (e.g. m000psj8)');
    });

    it('PATCHes a resolved PID when the curator pastes a brand URL without clicking Resolve', async () => {
      const submit = vi.fn();
      dialogOpen.mockReturnValue({
        componentInstance: { submit },
        afterClosed: () => of({ updated: true, response: {} })
      });
      const { sut } = await openDetails({ bbcSoundsBrandPid: '', hasBbcSoundsEpisode: true });

      sut.form()!.controls.bbcSoundsBrandPid.setValue(
        'https://www.bbc.co.uk/sounds/brand/m000psj8'
      );
      await sut.onSubmit();

      expect(sut.form()!.controls.bbcSoundsBrandPid.value).toBe('m000psj8');
      expect(submit).toHaveBeenCalledWith(
        'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        { bbcSoundsBrandPid: 'm000psj8' }
      );
      expect(snackOpen).not.toHaveBeenCalledWith(
        BBC_SOUNDS_BRAND_PID_RESOLVE_FAILURE,
        expect.anything(),
        expect.anything()
      );
    });

    it('rejects a URL paste without Sounds evidence and does not PATCH', async () => {
      const { sut } = await openDetails({ bbcSoundsBrandPid: '', hasBbcSoundsEpisode: false });

      sut.form()!.controls.bbcSoundsBrandPid.setValue(
        'https://www.bbc.co.uk/sounds/brand/m000psj8'
      );
      await sut.onSubmit();

      expect(snackOpen).toHaveBeenCalledWith(BBC_SOUNDS_BRAND_PID_RESOLVE_FAILURE, 'Ok', {
        duration: 8000
      });
      expect(dialogOpen.mock.calls.some((c) => c[0] === ConfirmComponent)).toBe(false);
      expect(dialogOpen.mock.calls.some((c) => c[0] === EditPodcastSendComponent)).toBe(false);
    });

    it('asks for BBC confirm when setting a PID without Sounds evidence; Cancel leaves unsaved', async () => {
      dialogOpen.mockReturnValue({ afterClosed: () => of({ result: false }) });
      const { sut } = await openDetails({ bbcSoundsBrandPid: '', hasBbcSoundsEpisode: false });

      sut.form()!.controls.bbcSoundsBrandPid.setValue('m000psj8');
      await sut.onSubmit();

      expect(dialogOpen).toHaveBeenCalledWith(ConfirmComponent, {
        data: {
          title: BBC_SOUNDS_BRAND_PID_CONFIRM_TITLE,
          question: BBC_SOUNDS_BRAND_PID_CONFIRM_QUESTION
        }
      });
      expect(dialogOpen.mock.calls.some((c) => c[0] === EditPodcastSendComponent)).toBe(false);
    });

    it('continues PATCH after Yes on the BBC confirm when there is no Sounds evidence', async () => {
      const submit = vi.fn();
      dialogOpen
        .mockReturnValueOnce({ afterClosed: () => of({ result: true }) })
        .mockReturnValueOnce({
          componentInstance: { submit },
          afterClosed: () => of({ updated: true, response: {} })
        });
      const { sut } = await openDetails({ bbcSoundsBrandPid: '', hasBbcSoundsEpisode: false });

      sut.form()!.controls.bbcSoundsBrandPid.setValue('m000psj8');
      await sut.onSubmit();

      expect(dialogOpen.mock.calls[0][0]).toBe(ConfirmComponent);
      expect(dialogOpen.mock.calls[1][0]).toBe(EditPodcastSendComponent);
      expect(submit).toHaveBeenCalledWith(
        'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        { bbcSoundsBrandPid: 'm000psj8' }
      );
    });
  });

  it('on 409 loads each id, lets the curator pick, then binds the chosen podcast', async () => {
    const firstId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const secondId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    dialogOpen.mockReturnValue({
      afterClosed: () =>
        of({
          id: secondId,
          name: podcastName,
          youTubeChannelId: 'UC-second',
          twitterHandle: '@AP'
        })
    });
    const dialog = create();
    (await expectSoon(getUrl)).flush([firstId, secondId], { status: 409, statusText: 'Conflict' });
    const firstGet = await expectSoon(new URL(`/podcast/${firstId}`, environment.api).toString());
    firstGet.flush(
      syntheticPodcast({
        id: firstId,
        name: podcastName,
        spotifyId: 'spotify-first',
        youTubeChannelId: 'UC-first',
        twitterHandle: '@AP_Archive',
        blueskyHandle: 'archive.bsky.social'
      })
    );
    const secondGet = await expectSoon(new URL(`/podcast/${secondId}`, environment.api).toString());
    secondGet.flush(
      syntheticPodcast({
        id: secondId,
        name: podcastName,
        spotifyId: 'spotify-second',
        youTubeChannelId: 'UC-second',
        twitterHandle: '@AP',
        blueskyHandle: 'ap.bsky.social'
      })
    );
    (await expectSoon(subjectsUrl)).flush([{ name: 'Arts' }]);
    (await expectSoon(languagesUrl)).flush({ en: 'English' });
    await settle();

    expect(dialogOpen).toHaveBeenCalled();
    const pickerData = dialogOpen.mock.calls[0][1].data;
    expect(pickerData.title).toBe('Choose podcast');
    expect(pickerData.itemNounPlural).toBe('podcasts');
    expect(pickerData.candidates).toEqual([
      expect.objectContaining({
        id: firstId,
        name: podcastName,
        spotifyId: 'spotify-first',
        youTubeChannelId: 'UC-first',
        twitterHandle: '@AP_Archive',
        blueskyHandle: 'archive.bsky.social'
      }),
      expect.objectContaining({
        id: secondId,
        name: podcastName,
        spotifyId: 'spotify-second',
        youTubeChannelId: 'UC-second',
        twitterHandle: '@AP',
        blueskyHandle: 'ap.bsky.social'
      })
    ]);
    expect(dialog.podcastId).toBe(secondId);
    expect(dialog.originalPodcast?.youTubeChannelId).toBe('UC-second');
    expect(dialog.originalPodcast?.twitterHandle).toBe('@AP');
    expect(dialog.form()?.value.youTubeChannelId).toBe('UC-second');
    expect(dialog.form()?.value.twitterHandle).toBe('@AP');
    expect(dialog.isLoading()).toBe(false);
    expect(dialog.conflict()).toBe(false);
    expect(close).not.toHaveBeenCalled();
  });

  describe('films kept as podcast (website #867, RPP #1938)', () => {
    const podcastId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const filmA = '11111111-1111-4111-8111-111111111111';
    const filmB = '22222222-2222-4222-8222-222222222222';
    const filmUrl = (id: string) => new URL(`/film/${id}`, environment.api).toString();

    async function open(declinedFilmIds?: string[]) {
      const fixture = TestBed.createComponent(EditPodcastDialogComponent);
      fixture.detectChanges();
      const sut = fixture.componentInstance as unknown as Internals;
      (await expectSoon(getUrl)).flush(syntheticPodcast({ id: podcastId, name: podcastName, declinedFilmIds }));
      (await expectSoon(subjectsUrl)).flush([]);
      (await expectSoon(languagesUrl)).flush({ en: 'English' });
      await settle();
      const show = async () => {
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
      };
      sut.selectedTabIndex.set(1);
      await show();
      const host = fixture.nativeElement as HTMLElement;
      const rows = () => Array.from(host.querySelectorAll('.declined-film')).map(r => r.querySelector('.declined-film__name')!.textContent!.trim());
      const remove = async (name: string) => {
        host.querySelector<HTMLButtonElement>(`button[aria-label="Offer ${name} again"]`)!.click();
        await show();
      };
      return { sut, host, rows, remove, show };
    }

    function mockSend() {
      const submit = vi.fn();
      dialogOpen.mockReturnValue({ componentInstance: { submit }, afterClosed: () => of({ updated: false }) });
      return submit;
    }

    async function withTwoFilms() {
      const dialog = await open([filmA, filmB]);
      (await expectSoon(filmUrl(filmA))).flush({ id: filmA, name: 'Synthetic Film' });
      (await expectSoon(filmUrl(filmB))).flush({}, { status: 404, statusText: 'Not Found' });
      await settle();
      await dialog.show();
      return dialog;
    }

    it('lists each film by name, and by id when it cannot be read', async () => {
      const { rows } = await withTwoFilms();

      expect(rows()).toEqual(['Synthetic Film', filmB]);
    });

    it('removing one saves the remaining ids', async () => {
      const submit = mockSend();
      const { sut, rows, remove } = await withTwoFilms();

      await remove('Synthetic Film');
      expect(rows()).toEqual([filmB]);
      await sut.onSubmit();

      expect(submit).toHaveBeenCalledWith(podcastId, { declinedFilmIds: [filmB] });
    });

    it('removing all saves an empty list', async () => {
      const submit = mockSend();
      const { sut, remove } = await withTwoFilms();

      await remove('Synthetic Film');
      await remove(filmB);
      await sut.onSubmit();

      expect(submit).toHaveBeenCalledWith(podcastId, { declinedFilmIds: [] });
    });

    it('an unchanged list is not sent', async () => {
      const { sut } = await withTwoFilms();

      await sut.onSubmit();

      expect(close).toHaveBeenCalledWith({ noChange: true });
    });

    it('shows nothing for a podcast with no declined films', async () => {
      const { host } = await open();

      expect(host.querySelector('.declined-films')).toBeNull();
    });
  });
});
