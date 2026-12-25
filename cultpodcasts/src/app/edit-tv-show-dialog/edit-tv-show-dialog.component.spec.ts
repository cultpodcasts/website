import { HTTP_INTERCEPTORS, provideHttpClient, withInterceptors, withInterceptorsFromDi } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { FormArray } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialog, MatDialogRef } from '@angular/material/dialog';
import { MATERIAL_ANIMATIONS } from '@angular/material/core';
import { MatSnackBar } from '@angular/material/snack-bar';
import { ReplaySubject, of } from 'rxjs';
import { environment } from '../../environments/environment';
import { authInterceptor } from '../auth.interceptor';
import { AuthServiceWrapper } from '../auth-service-wrapper.class';
import { CatalogueParentEditModel } from '../catalogue-parent-edit';
import { TrailerEditGroup } from '../playable-edit-form.util';
import { staleTrailersMessage } from '../trailer';
import { JsonDateInterceptor } from '../json-date.interceptor';
import {
  CATALOGUE_PARENT_IDENTITY_TAB_INDEX,
  CATALOGUE_PARENT_SOCIAL_TAB_INDEX,
  PODCAST_DETAILS_TAB_INDEX,
  PODCAST_META_TAB_INDEX,
  PODCAST_REGEXS_TAB_INDEX
} from '../podcast-form.util';
import {
  YOU_TUBE_PLAYLIST_CHANNEL_MISMATCH,
  YOU_TUBE_PLAYLIST_ID_INVALID,
  YOU_TUBE_PLAYLIST_LOOKUP_FAILED,
  YOU_TUBE_PLAYLIST_NOT_FOUND,
  YOU_TUBE_PLAYLIST_NOT_FOUND_MESSAGE,
  YOU_TUBE_PLAYLIST_OWNER_LOOKUP_FAILED_MESSAGE
} from '../youtube-playlist-edit-error';
import { EditTvShowDialogComponent, TV_SHOW_TRAILERS_TAB_INDEX } from './edit-tv-show-dialog.component';

const showId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
type Internals = {
  model(): CatalogueParentEditModel | null;
  editor: {
    defaultSubjects(): string[];
    filteredIgnoredSubjects(model: CatalogueParentEditModel | null): string[];
    languages(): Record<string, string>;
    includeTitleRegexPresets(): { name: string; pattern: string }[];
    applyIncludeTitleRegexPreset(model: CatalogueParentEditModel | null, pattern: string): void;
    applyTitleRegexPreset(model: CatalogueParentEditModel | null, pattern: string): void;
  };
  trailers: FormArray<TrailerEditGroup>;
  lookUpIdentity(): Promise<void>;
  identityLookupMessage(): string;
  clearIdentityField(field: 'imdbId' | 'tvdbId' | 'tmdbId'): void;
  selectedTabIndex: { (): number; set(index: number): void };
  identityInvalid(): boolean;
  save(): Promise<void>; notFound(): boolean; saveError(): boolean; saveErrorMessage(): string; appleIdInvalid(): boolean; minimumDurationInvalid(): boolean; publicationDelayInvalid(): boolean };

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
  for (let i = 0; i < 10; i++) {
    await Promise.resolve();
  }
}

/** Clicks a tab header and waits for its lazy body to render. */
async function showTab(fixture: ComponentFixture<EditTvShowDialogComponent>, label: string) {
  fixture.detectChanges();
  const tab = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>('[role="tab"]'))
    .find((t) => t.textContent?.trim() === label);
  expect(tab).toBeTruthy();
  tab!.click();
  for (let i = 0; i < 5; i++) {
    fixture.detectChanges();
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  fixture.detectChanges();
}

/** Renders the Flags tab (tab bodies are lazy) and returns its text. */
async function flagsTabText(fixture: ComponentFixture<EditTvShowDialogComponent>): Promise<string> {
  await showTab(fixture, 'Flags');
  const body = fixture.debugElement.queryAll(By.css('.flags'));
  expect(body.length).toBe(1);
  return (body[0].nativeElement as HTMLElement).textContent ?? '';
}

function tabLabels(fixture: ComponentFixture<EditTvShowDialogComponent>): (string | undefined)[] {
  return Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('[role="tab"]')).map((t) => t.textContent?.trim());
}

/** Providers shared by the TV show and news outlet blocks. */
function dialogProviders(
  data: { hub: 'tv' | 'news'; name: string },
  close: unknown,
  snackOpen: unknown,
  roles: ReplaySubject<string[]>
) {
  return [
    provideZonelessChangeDetection(),
    // Tab bodies switch on animation end, which jsdom never fires.
    { provide: MATERIAL_ANIMATIONS, useValue: { animationsDisabled: true } },
    provideHttpClient(withInterceptors([authInterceptor])),
    provideHttpClientTesting(),
    { provide: MAT_DIALOG_DATA, useValue: data },
    { provide: MatDialogRef, useValue: { close } },
    { provide: MatSnackBar, useValue: { open: snackOpen } },
    {
      provide: AuthServiceWrapper,
      useValue: { authService: { getAccessTokenSilently: () => of('test-token') }, roles }
    }
  ];
}

describe('EditTvShowDialogComponent', () => {
  let close: ReturnType<typeof vi.fn>;
  let confirmOpen: ReturnType<typeof vi.fn>;
  let snackOpen: ReturnType<typeof vi.fn>;
  let confirmAnswer: { result: boolean } | undefined;
  let roles: ReplaySubject<string[]>;
  const getUrl = new URL('/tvshow/Nightly', environment.api).toString();
  const patchUrl = new URL(`/tvshow/${showId}`, environment.api).toString();
  const subjectsUrl = new URL('/subjects', environment.api).toString();
  const languagesUrl = new URL('/languages', environment.api).toString();
  const lookupUrl = new URL('/catalogue/identity/lookup', environment.api).toString();

  beforeEach(async () => {
    close = vi.fn();
    snackOpen = vi.fn();
    confirmAnswer = { result: true };
    confirmOpen = vi.fn(() => ({ afterClosed: () => of(confirmAnswer) }));
    roles = new ReplaySubject<string[]>(1);
    roles.next(['Curator', 'Admin']);
    await TestBed.configureTestingModule({
      imports: [EditTvShowDialogComponent],
      providers: dialogProviders({ hub: 'tv', name: 'Nightly' }, close, snackOpen, roles)
    })
      // MatDialogModule (imported by the component) provides its own MatDialog, so override it everywhere.
      .overrideProvider(MatDialog, { useValue: { open: (...args: unknown[]) => (confirmOpen as unknown as (...a: unknown[]) => unknown)(...args) } })
      .compileComponents();
  });

  afterEach(() => TestBed.inject(HttpTestingController).verify());

  /** The dialog loads the show, `/subjects` and `/languages` together, like the podcast edit dialog. */
  async function loadWith(show: object, subjects = [{ name: 'Arts' }, { name: 'Sport' }], languages: Record<string, string> = { en: 'English', fr: 'French' }) {
    (await expectSoon(getUrl)).flush(show);
    (await expectSoon(subjectsUrl)).flush(subjects);
    (await expectSoon(languagesUrl)).flush(languages);
  }

  function create(): Internals {
    const fixture = TestBed.createComponent(EditTvShowDialogComponent);
    fixture.detectChanges();
    return fixture.componentInstance as unknown as Internals;
  }

  it('loads by name, PATCHes only the changed fields by id, and closes on 202', async () => {
    const dialog = create();
    await loadWith({ id: showId, name: 'Nightly', publisher: 'Net', tvdbId: 321, imdbId: 'tt0000001' });
    await settle();
    const model = dialog.model()!;
    model.publisher = 'Network Two';
    model.tvdbId = '';
    model.imdbId = 'tt0000002';
    const done = dialog.save();
    const req = await expectSoon(patchUrl);
    expect(req.request.method).toBe('PATCH');
    expect(req.request.body).toEqual({ publisher: 'Network Two', imdbId: 'tt0000002', tvdbId: 0 });
    req.flush(null, { status: 202, statusText: 'Accepted' });
    await done;
    expect(close).toHaveBeenCalledWith({ updated: true });
  });

  describe('trailers (RPP #1412)', () => {
    const stored = [
      { id: 't1', title: 'Synthetic Teaser', url: 'https://www.youtube.com/watch?v=synthetic01', duration: '0:02:11' },
      { id: 't2', title: 'Synthetic Clip', url: 'https://archive.org/details/synthetic-clip', duration: '0:00:45' },
      { id: 't3', title: 'Synthetic Extra', url: 'https://example.org/extra', duration: '0:01:00' }
    ];

    async function loadShow(trailers: object[] | null = stored) {
      const fixture = TestBed.createComponent(EditTvShowDialogComponent);
      fixture.detectChanges();
      await loadWith({ id: showId, name: 'Nightly', ...(trailers ? { trailers } : {}) });
      await settle();
      return { fixture, dialog: fixture.componentInstance as unknown as Internals };
    }

    it('lists the show\'s trailers on a Trailers tab, one editable title each', async () => {
      const { fixture, dialog } = await loadShow();

      expect(dialog.trailers.getRawValue()).toEqual([
        { id: 't1', title: 'Synthetic Teaser' },
        { id: 't2', title: 'Synthetic Clip' },
        { id: 't3', title: 'Synthetic Extra' }
      ]);
      await showTab(fixture, 'Trailers');
      const inputs = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('app-trailers-edit input')) as HTMLInputElement[];
      expect(inputs.map(i => i.value)).toEqual(['Synthetic Teaser', 'Synthetic Clip', 'Synthetic Extra']);
    });

    it('shows the posted marks of the show it loaded on the Trailers tab (RPP #1903)', async () => {
      const [first, ...rest] = stored;
      const { fixture, dialog } = await loadShow([{ ...first, blueskyPosted: true }, ...rest]);

      await showTab(fixture, 'Trailers');
      const marks = (fixture.nativeElement as HTMLElement).querySelectorAll('app-trailers-edit .posted-mark');
      expect(Array.from(marks).map(mark => mark.getAttribute('aria-label'))).toEqual(['Posted to Bluesky']);
      expect(dialog.trailers.getRawValue()[0]).toEqual({ id: 't1', title: 'Synthetic Teaser' });
    });

    it('tells a show with no trailers how to attach one', async () => {
      const { fixture, dialog } = await loadShow(null);

      expect(dialog.trailers.length).toBe(0);
      await showTab(fixture, 'Trailers');
      const empty = (fixture.nativeElement as HTMLElement).querySelector('app-trailers-edit .empty')?.textContent as string;
      expect(empty).toContain('"Attach as TV trailer/clip"');
      expect(empty).toContain('Pick this TV show there');
    });

    it('PATCHes the kept trailers in the new order with a rename, and the ids it loaded as expectedTrailerIds', async () => {
      const { dialog } = await loadShow();
      const [first, , third] = dialog.trailers.controls;
      dialog.trailers.clear();
      dialog.trailers.push(third);
      dialog.trailers.push(first);
      first.controls.title.setValue('  Renamed Teaser ');

      const done = dialog.save();
      const req = await expectSoon(patchUrl);

      expect(req.request.method).toBe('PATCH');
      expect(req.request.body).toEqual({
        trailers: [{ id: 't3', title: 'Synthetic Extra' }, { id: 't1', title: 'Renamed Teaser' }],
        expectedTrailerIds: ['t1', 't2', 't3']
      });
      req.flush(null, { status: 202, statusText: 'Accepted' });
      await done;
      expect(close).toHaveBeenCalledWith({ updated: true });
    });

    it('a removed trailer is left out of the keep-list but stays in expectedTrailerIds, so the server can tell it was seen', async () => {
      const { dialog } = await loadShow();
      dialog.trailers.removeAt(1);

      const done = dialog.save();
      const req = await expectSoon(patchUrl);

      expect(req.request.body).toEqual({
        trailers: [{ id: 't1', title: 'Synthetic Teaser' }, { id: 't3', title: 'Synthetic Extra' }],
        expectedTrailerIds: ['t1', 't2', 't3']
      });
      req.flush(null, { status: 202, statusText: 'Accepted' });
      await done;
    });

    it('removing every trailer sends an empty keep-list', async () => {
      const { dialog } = await loadShow();
      dialog.trailers.clear();

      const done = dialog.save();
      const req = await expectSoon(patchUrl);

      expect(req.request.body).toEqual({ trailers: [], expectedTrailerIds: ['t1', 't2', 't3'] });
      req.flush(null, { status: 202, statusText: 'Accepted' });
      await done;
    });

    it('sends no trailer fields when only another field changed, so a trailer attached since is never at risk', async () => {
      const { dialog } = await loadShow();
      dialog.model()!.publisher = 'Network Two';

      const done = dialog.save();
      const req = await expectSoon(patchUrl);

      expect(req.request.body).toEqual({ publisher: 'Network Two' });
      req.flush(null, { status: 202, statusText: 'Accepted' });
      await done;
    });

    it('closes with noChange and sends nothing when the trailers are untouched', async () => {
      const { dialog } = await loadShow();

      await dialog.save();

      expect(close).toHaveBeenCalledWith({ noChange: true });
    });

    it('a 409 naming trailers attached since the editor opened saves nothing and says so, keeping the edits', async () => {
      const { fixture, dialog } = await loadShow();
      dialog.trailers.removeAt(0);

      const done = dialog.save();
      (await expectSoon(patchUrl)).flush(
        { message: 'Trailers changed', unexpectedTrailerIds: ['t9'] },
        { status: 409, statusText: 'Conflict' }
      );
      await done;
      fixture.detectChanges();

      expect(dialog.saveError()).toBe(true);
      expect(dialog.saveErrorMessage()).toBe(staleTrailersMessage(1, 'tv'));
      expect((fixture.nativeElement as HTMLElement).querySelector('#error')?.textContent?.trim()).toBe(staleTrailersMessage(1, 'tv'));
      expect(dialog.trailers.getRawValue().map(t => t.id)).toEqual(['t2', 't3']);
      expect(close).not.toHaveBeenCalled();
    });

    it('a 409 about something else still shows its own conflict message, not the trailer one', async () => {
      const { dialog } = await loadShow();
      dialog.trailers.removeAt(0);

      const done = dialog.save();
      (await expectSoon(patchUrl)).flush(
        { message: 'spotifyId is already used by another show', ids: [showId] },
        { status: 409, statusText: 'Conflict' }
      );
      await done;

      expect(dialog.saveErrorMessage()).toContain('spotifyId is already used by another show');
    });

    it('blocks Save on a blank trailer title and opens the Trailers tab', async () => {
      const { dialog } = await loadShow();
      dialog.trailers.at(1).controls.title.setValue('   ');

      await dialog.save();

      TestBed.inject(HttpTestingController).expectNone(patchUrl);
      expect(dialog.selectedTabIndex()).toBe(TV_SHOW_TRAILERS_TAB_INDEX);
      expect(dialog.trailers.at(1).controls.title.touched).toBe(true);
      expect(close).not.toHaveBeenCalled();
    });

    it('does not block an unrelated edit because a stored trailer has no title', async () => {
      const { dialog } = await loadShow([{ ...stored[0], title: '' }, stored[1]]);
      expect(dialog.trailers.invalid).toBe(true);
      dialog.model()!.publisher = 'Network Two';

      const done = dialog.save();
      const req = await expectSoon(patchUrl);

      expect(req.request.body).toEqual({ publisher: 'Network Two' });
      req.flush(null, { status: 202, statusText: 'Accepted' });
      await done;
      expect(close).toHaveBeenCalledWith({ updated: true });
    });
  });

  it('Flags tab has the checkboxes without helper text and without Skip Enriching From YouTube', async () => {
    const fixture = TestBed.createComponent(EditTvShowDialogComponent);
    fixture.detectChanges();
    await loadWith({ id: showId, name: 'Nightly', skipEnrichingFromYouTube: true });
    await settle();
    const text = await flagsTabText(fixture);
    for (const label of ['Removed', 'Index All Episodes', 'Bypass Short Episode Checking', 'Always promote as hero', 'Ignore All Episodes']) {
      expect(text).toContain(label);
    }
    expect(text).not.toContain('Skip Enriching From YouTube');
    expect(text).not.toContain("You'll be asked to confirm");
    expect(fixture.debugElement.queryAll(By.css('.flags .hint')).length).toBe(0);
  });

  it('TV show tabs follow the podcast edit dialog order, with Identity then Trailers last', async () => {
    const fixture = TestBed.createComponent(EditTvShowDialogComponent);
    fixture.detectChanges();
    await loadWith({ id: showId, name: 'Nightly' });
    await settle();
    fixture.detectChanges();
    const tabs = tabLabels(fixture);
    expect(tabs).toEqual(['Details', 'Flags', 'Subjects', 'Social', 'Meta', 'Regexs', 'Identity', 'Trailers']);
    expect(tabs.indexOf('Meta')).toBe(PODCAST_META_TAB_INDEX);
    expect(tabs.indexOf('Regexs')).toBe(PODCAST_REGEXS_TAB_INDEX);
    expect(tabs.indexOf('Identity')).toBe(CATALOGUE_PARENT_IDENTITY_TAB_INDEX);
    expect(tabs.indexOf('Trailers')).toBe(TV_SHOW_TRAILERS_TAB_INDEX);
  });

  it('keeps a stored skipEnrichingFromYouTube out of the PATCH when other flags change', async () => {
    const dialog = create();
    await loadWith({ id: showId, name: 'Nightly', skipEnrichingFromYouTube: true });
    await settle();
    dialog.model()!.alwaysPromoteAsHero = true;
    const done = dialog.save();
    const req = await expectSoon(patchUrl);
    expect(req.request.body).toEqual({ alwaysPromoteAsHero: true });
    req.flush(null, { status: 202, statusText: 'Accepted' });
    await done;
  });

  it('closes with noChange and sends nothing when unchanged', async () => {
    const dialog = create();
    await loadWith({ id: showId, name: 'Nightly' });
    await settle();
    await dialog.save();
    expect(close).toHaveBeenCalledWith({ noChange: true });
  });

  it('surfaces YouTube playlist ownership Api errors and keeps the curator edits in place', async () => {
    const fixture = TestBed.createComponent(EditTvShowDialogComponent);
    fixture.detectChanges();
    await loadWith({ id: showId, name: 'Nightly', youTubePlaylistId: 'PLsyntheticplaylistold000000000000' });
    await settle();
    const dialog = fixture.componentInstance as unknown as Internals;
    const model = dialog.model()!;
    model.youTubePlaylistId = 'PLsyntheticplaylistnew000000000000';
    const invalid =
      "YouTube playlist id 'not-a-playlist' is invalid. Use a playlist id like PL… (Did you mean UC… as a channel id?).";
    let done = dialog.save();
    (await expectSoon(patchUrl)).flush(
      { message: invalid, code: YOU_TUBE_PLAYLIST_ID_INVALID },
      { status: 400, statusText: 'Bad Request' }
    );
    await done;
    fixture.detectChanges();
    expect(dialog.saveError()).toBe(true);
    expect(fixture.nativeElement.querySelector('#error')?.textContent?.trim()).toBe(invalid);
    expect(dialog.model()!.youTubePlaylistId).toBe('PLsyntheticplaylistnew000000000000');
    expect(close).not.toHaveBeenCalled();

    const mismatch = 'Playlist PLsyntheticplaylistnew000000000000 is owned by channel UCsyntheticother.';
    done = dialog.save();
    (await expectSoon(patchUrl)).flush(
      { message: mismatch, code: YOU_TUBE_PLAYLIST_CHANNEL_MISMATCH },
      { status: 400, statusText: 'Bad Request' }
    );
    await done;
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('#error')?.textContent?.trim()).toBe(mismatch);

    done = dialog.save();
    (await expectSoon(patchUrl)).flush(
      { message: 'not found', code: YOU_TUBE_PLAYLIST_NOT_FOUND },
      { status: 400, statusText: 'Bad Request' }
    );
    await done;
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('#error')?.textContent?.trim()).toBe(YOU_TUBE_PLAYLIST_NOT_FOUND_MESSAGE);

    done = dialog.save();
    (await expectSoon(patchUrl)).flush(
      { message: 'lookup failed', code: YOU_TUBE_PLAYLIST_LOOKUP_FAILED, retryable: true },
      { status: 503, statusText: 'Service Unavailable' }
    );
    await done;
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('#error')?.textContent?.trim())
      .toBe(YOU_TUBE_PLAYLIST_OWNER_LOOKUP_FAILED_MESSAGE);
    expect(dialog.model()!.youTubePlaylistId).toBe('PLsyntheticplaylistnew000000000000');
    // Save-as-retry: no separate Try again; Save stays present and enabled after a retryable 503.
    const save = Array.from(fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>).find(
      (b) => b.textContent?.trim() === 'Save'
    );
    expect(save).toBeTruthy();
    expect(save!.disabled).toBe(false);
  });

  it('shows not found on 404 and offers no form', async () => {
    const dialog = create();
    (await expectSoon(getUrl)).flush(null, { status: 404, statusText: 'Not Found' });
    await settle();
    expect(dialog.notFound()).toBe(true);
    expect(dialog.model()).toBeNull();
  });

  it('on 409 loads each id, lets the curator pick, then opens the form for that outlet', async () => {
    const firstId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const secondId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    confirmOpen.mockReturnValue({
      afterClosed: () => of({ id: secondId, name: 'Nightly', youTubeChannelId: 'UC-second' })
    });
    const dialog = create();
    (await expectSoon(getUrl)).flush([firstId, secondId], { status: 409, statusText: 'Conflict' });
    const firstGet = await expectSoon(new URL(`/tvshow/${firstId}`, environment.api).toString());
    firstGet.flush({
      id: firstId,
      name: 'Nightly',
      youTubeChannelId: 'UC-first',
      twitterHandle: '@one'
    });
    const secondGet = await expectSoon(new URL(`/tvshow/${secondId}`, environment.api).toString());
    secondGet.flush({
      id: secondId,
      name: 'Nightly',
      youTubeChannelId: 'UC-second',
      twitterHandle: '@two'
    });
    (await expectSoon(subjectsUrl)).flush([{ name: 'Arts' }]);
    (await expectSoon(languagesUrl)).flush({ en: 'English' });
    await settle();
    expect(confirmOpen).toHaveBeenCalled();
    const pickerData = confirmOpen.mock.calls[0][1].data;
    expect(pickerData.title).toBe('Choose tv show');
    expect(pickerData.itemNounPlural).toBe('TV shows');
    expect(pickerData.candidates).toEqual([
      expect.objectContaining({
        id: firstId,
        name: 'Nightly',
        youTubeChannelId: 'UC-first',
        twitterHandle: '@one'
      }),
      expect.objectContaining({
        id: secondId,
        name: 'Nightly',
        youTubeChannelId: 'UC-second',
        twitterHandle: '@two'
      })
    ]);
    expect(dialog.model()?.youTubeChannelId).toBe('UC-second');
    expect(close).not.toHaveBeenCalled();
  });

  it('never PATCHes the read-only YouTube channel id, even if the model changes or blanks it', async () => {
    const dialog = create();
    await loadWith({ id: showId, name: 'Nightly', appleId: 55, youTubeChannelId: 'UCcccccccccccccccccccccc' });
    await settle();
    const model = dialog.model()!;
    model.youTubeChannelId = '';
    model.appleId = '';
    const done = dialog.save();
    const req = await expectSoon(patchUrl);
    expect(req.request.body).toEqual({ nullAppleId: true });
    expect('youTubeChannelId' in req.request.body).toBe(false);
    req.flush(null, { status: 202, statusText: 'Accepted' });
    await done;
    expect(close).toHaveBeenCalledWith({ updated: true });
  });

  async function channelInput(playlistId: string) {
    const fixture = TestBed.createComponent(EditTvShowDialogComponent);
    fixture.detectChanges();
    await loadWith({ id: showId, name: 'Nightly', youTubeChannelId: 'UCcccccccccccccccccccccc', youTubePlaylistId: playlistId });
    await settle();
    await showTab(fixture, 'Details');
    await settle();
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const input = root.querySelector<HTMLInputElement>('input[name="youTubeChannelId"]')!;
    return {
      input,
      field: input.closest<HTMLElement>('mat-form-field')!,
      hint: root.querySelector<HTMLElement>('#youtube-channel-ignored')
    };
  }

  it('shows the YouTube channel id read-only, like the podcast edit dialog', async () => {
    const { input } = await channelInput('');
    expect(input.readOnly).toBe(true);
    expect(input.disabled).toBe(false);
    expect(input.value).toBe('UCcccccccccccccccccccccc');
  });

  it('greys out the read-only YouTube channel id with a hint while a playlist id is set (RPP #1177)', async () => {
    const { input, field, hint } = await channelInput('PLsyntheticplaylist0000000000000000');
    expect(input.readOnly).toBe(true);
    expect(input.value).toBe('UCcccccccccccccccccccccc');
    expect(field.classList).toContain('channel-ignored');
    expect(hint?.textContent).toContain('Not used for indexing while a playlist id is set');
    expect(input.getAttribute('aria-describedby')).toContain('youtube-channel-ignored');
  });

  it('shows the YouTube channel id without greying or a hint when there is no playlist id', async () => {
    const { input, field, hint } = await channelInput('');
    expect(field.classList).not.toContain('channel-ignored');
    expect(input.getAttribute('aria-describedby')).toBeNull();
    expect(hint).toBeNull();
  });

  it('Force full walk confirms, PATCHes clearYouTubeIndexingHints, re-GETs, and shows the empty hints copy', async () => {
    const playlistId = 'PLsyntheticplaylist0000000000000000';
    const fixture = TestBed.createComponent(EditTvShowDialogComponent);
    fixture.detectChanges();
    await loadWith({
      id: showId,
      name: 'Nightly',
      youTubePlaylistId: playlistId,
      youTubeIndexingHints: {
        playlistId,
        playlistItemCount: 12,
        lastFullWalk: '2026-11-01T12:00:00Z'
      }
    });
    await settle();
    await showTab(fixture, 'Details');
    await settle();
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.textContent).toContain('Playlist item count: 12');
    const forceBtn = Array.from(root.querySelectorAll('button') as NodeListOf<HTMLButtonElement>).find(
      (b) => b.textContent?.trim() === 'Force full walk'
    );
    expect(forceBtn).toBeTruthy();
    forceBtn!.click();
    await settle();
    expect(confirmOpen).toHaveBeenCalled();
    expect(confirmOpen.mock.calls[confirmOpen.mock.calls.length - 1][1].data.title).toContain('Force full YouTube walk');
    const patchReq = await expectSoon(patchUrl);
    expect(patchReq.request.method).toBe('PATCH');
    expect(patchReq.request.body).toEqual({ clearYouTubeIndexingHints: true });
    patchReq.flush(null, { status: 202, statusText: 'Accepted' });
    await settle();
    const refreshUrl = new URL(`/tvshow/${showId}`, environment.api).toString();
    const refreshReq = await expectSoon(refreshUrl);
    expect(refreshReq.request.method).toBe('GET');
    refreshReq.flush({
      id: showId,
      name: 'Nightly',
      youTubePlaylistId: playlistId,
      youTubeIndexingHints: null
    });
    await settle();
    fixture.detectChanges();
    expect(root.textContent).toContain('No hints (next pass does a full walk)');
    expect(
      Array.from(root.querySelectorAll('button') as NodeListOf<HTMLButtonElement>).find(
        (b) => b.textContent?.trim() === 'Force full walk'
      )
    ).toBeUndefined();
    expect(snackOpen).toHaveBeenCalledWith(
      'Indexing hints cleared. Next pass will do a full walk.',
      'Ok',
      { duration: 8000 }
    );
  });

  it('PATCHes the Twitter and Bluesky handles with their @ prefix when the curator omitted it (website#791)', async () => {
    const dialog = create();
    await loadWith({ id: showId, name: 'Nightly' });
    await settle();
    const model = dialog.model()!;
    model.twitterHandle = 'sheffieldstar';
    model.blueskyHandle = 'star.example.com';
    model.hashTag = 'sheffield';
    const done = dialog.save();
    const req = await expectSoon(patchUrl);
    expect(req.request.body).toEqual({
      twitterHandle: '@sheffieldstar',
      blueskyHandle: '@star.example.com',
      hashTag: '#sheffield'
    });
    req.flush(null, { status: 202, statusText: 'Accepted' });
    await done;
    expect(close).toHaveBeenCalledWith({ updated: true });
  });

  it('blocks Save on an invalid Twitter handle and switches to the Social tab (website#791)', async () => {
    const dialog = create();
    await loadWith({ id: showId, name: 'Nightly' });
    await settle();
    dialog.selectedTabIndex.set(PODCAST_META_TAB_INDEX);
    dialog.model()!.twitterHandle = 'not-valid';
    await dialog.save();
    expect(dialog.selectedTabIndex()).toBe(CATALOGUE_PARENT_SOCIAL_TAB_INDEX);
    TestBed.inject(HttpTestingController).expectNone(patchUrl);
    expect(close).not.toHaveBeenCalled();
  });

  it('Save is disabled, the Bluesky field shows the error, for a bare no-dot name; a dotted handle re-enables Save and saves @name.bsky.social (website#791)', async () => {
    const fixture = TestBed.createComponent(EditTvShowDialogComponent);
    fixture.detectChanges();
    await loadWith({ id: showId, name: 'Nightly' });
    await settle();
    const dialog = fixture.componentInstance as unknown as Internals;
    const host = fixture.nativeElement as HTMLElement;
    const save = () => Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find((b) => b.textContent?.trim() === 'Save')!;
    const social = async (): Promise<void> => {
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
    };
    dialog.selectedTabIndex.set(CATALOGUE_PARENT_SOCIAL_TAB_INDEX);
    fixture.detectChanges();
    await settle();
    await social();
    const bluesky = () => host.querySelector<HTMLInputElement>('input[name="blueskyHandle"]')!;
    const type = async (text: string): Promise<void> => {
      bluesky().value = text;
      bluesky().dispatchEvent(new Event('input'));
      bluesky().dispatchEvent(new Event('blur'));
      await social();
    };

    for (const bare of ['name', '@name']) {
      await type(bare);
      expect(save().disabled, bare).toBe(true);
      expect(host.querySelector('#bluesky-handle-error')?.textContent, bare).toContain('@name');
    }
    await dialog.save();
    TestBed.inject(HttpTestingController).expectNone(patchUrl);

    await type('name.bsky.social');
    expect(save().disabled).toBe(false);
    expect(host.querySelector('#bluesky-handle-error')).toBeNull();
    const done = dialog.save();
    const req = await expectSoon(patchUrl);
    expect(req.request.body).toEqual({ blueskyHandle: '@name.bsky.social' });
    req.flush(null, { status: 202, statusText: 'Accepted' });
    await done;
    await type('my.domain.com');
    expect(save().disabled).toBe(false);
  });

  it('a stored bare Bluesky name opens with Save disabled, the Social tab highlighted and a note beside Save, from any tab (website#791)', async () => {
    const fixture = TestBed.createComponent(EditTvShowDialogComponent);
    fixture.detectChanges();
    await loadWith({ id: showId, name: 'Nightly', blueskyHandle: 'legacy' });
    await settle();
    fixture.detectChanges();
    await settle();
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    const save = Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find((b) => b.textContent?.trim() === 'Save')!;
    const socialTab = Array.from(host.querySelectorAll<HTMLElement>('[role="tab"]')).find((t) => t.textContent?.trim() === 'Social')!;

    expect(save.disabled).toBe(true);
    expect(socialTab.className).toContain('subjects-tab-highlight');
    expect(host.querySelector('#social-invalid-note')?.textContent).toContain('Social tab');
  });

  it('blocks Save on a non-numeric Apple id and switches to the Details tab', async () => {
    const dialog = create();
    await loadWith({ id: showId, name: 'Nightly' });
    await settle();
    dialog.selectedTabIndex.set(PODCAST_META_TAB_INDEX);
    dialog.model()!.appleId = 'abc';
    await dialog.save();
    expect(dialog.appleIdInvalid()).toBe(true);
    expect(dialog.selectedTabIndex()).toBe(PODCAST_DETAILS_TAB_INDEX);
    expect(close).not.toHaveBeenCalled();
  });

  it('PATCHes the podcast flags, release authority and durations with podcast wire names', async () => {
    const dialog = create();
    await loadWith({ id: showId, name: 'Nightly', releaseAuthority: 'YouTube', youTubePublicationDelay: '' });
    await settle();
    const model = dialog.model()!;
    model.bypassShortEpisodeChecking = true;
    model.alwaysPromoteAsHero = true;
    model.ignoreAllEpisodes = true;
    model.releaseAuthority = 'Unset';
    model.minimumDuration = '00:01:30';
    model.youTubePublicationDelay = '-1:00:00';
    const done = dialog.save();
    const req = await expectSoon(patchUrl);
    expect(req.request.body).toEqual({
      minimumDuration: '00:01:30',
      youTubePublicationDelay: '-1:00:00',
      bypassShortEpisodeChecking: true,
      alwaysPromoteAsHero: true,
      ignoreAllEpisodes: true,
      unsetReleaseAuthority: true
    });
    req.flush(null, { status: 202, statusText: 'Accepted' });
    await done;
    expect(close).toHaveBeenCalledWith({ updated: true });
  });

  it('blocks Save on an invalid minimum duration, flags only that field, and switches to Meta', async () => {
    const dialog = create();
    await loadWith({ id: showId, name: 'Nightly' });
    await settle();
    dialog.selectedTabIndex.set(PODCAST_DETAILS_TAB_INDEX);
    dialog.model()!.minimumDuration = 'ninety';
    await dialog.save();
    expect(dialog.minimumDurationInvalid()).toBe(true);
    expect(dialog.publicationDelayInvalid()).toBe(false);
    expect(dialog.selectedTabIndex()).toBe(PODCAST_META_TAB_INDEX);
    expect(close).not.toHaveBeenCalled();
  });

  it('blocks Save on an invalid publication delay, flags only that field, and switches to Details', async () => {
    const dialog = create();
    await loadWith({ id: showId, name: 'Nightly' });
    await settle();
    dialog.selectedTabIndex.set(PODCAST_META_TAB_INDEX);
    dialog.model()!.youTubePublicationDelay = 'an hour';
    await dialog.save();
    expect(dialog.publicationDelayInvalid()).toBe(true);
    expect(dialog.minimumDurationInvalid()).toBe(false);
    expect(dialog.selectedTabIndex()).toBe(PODCAST_DETAILS_TAB_INDEX);
    expect(close).not.toHaveBeenCalled();
  });

  it('when both durations are invalid, switches to Details (publication delay) before Meta', async () => {
    const dialog = create();
    await loadWith({ id: showId, name: 'Nightly' });
    await settle();
    dialog.selectedTabIndex.set(PODCAST_REGEXS_TAB_INDEX);
    dialog.model()!.minimumDuration = 'ninety';
    dialog.model()!.youTubePublicationDelay = 'an hour';
    await dialog.save();
    expect(dialog.publicationDelayInvalid()).toBe(true);
    expect(dialog.minimumDurationInvalid()).toBe(true);
    expect(dialog.selectedTabIndex()).toBe(PODCAST_DETAILS_TAB_INDEX);
    expect(close).not.toHaveBeenCalled();
  });

  it('blocks Save on invalid Identity ids and switches to the Identity tab', async () => {
    const dialog = create();
    await loadWith({ id: showId, name: 'Nightly' });
    await settle();
    dialog.selectedTabIndex.set(PODCAST_DETAILS_TAB_INDEX);
    dialog.model()!.imdbId = 'not-an-imdb-id';
    await dialog.save();
    expect(dialog.identityInvalid()).toBe(true);
    expect(dialog.selectedTabIndex()).toBe(CATALOGUE_PARENT_IDENTITY_TAB_INDEX);
    expect(close).not.toHaveBeenCalled();
  });

  it('saves when the stored publication delay is a day or more in the .NET "g" form', async () => {
    const dialog = create();
    await loadWith({ id: showId, name: 'Nightly', youTubePublicationDelay: '1:0:00:00' });
    await settle();
    dialog.model()!.description = 'Changed';
    const done = dialog.save();
    const req = await expectSoon(patchUrl);
    expect(req.request.body).toEqual({ description: 'Changed' });
    req.flush(null, { status: 202, statusText: 'Accepted' });
    await done;
    expect(dialog.publicationDelayInvalid()).toBe(false);
    expect(close).toHaveBeenCalledWith({ updated: true });
  });

  it('asks before removing, and sends nothing when the curator says No', async () => {
    confirmAnswer = { result: false };
    const dialog = create();
    await loadWith({ id: showId, name: 'Nightly', removed: false });
    await settle();
    dialog.model()!.removed = true;
    await dialog.save();
    expect(confirmOpen).toHaveBeenCalledTimes(1);
    expect(confirmOpen.mock.calls[0][1].data.question).toContain('all of its episodes will be hidden');
    expect(close).not.toHaveBeenCalled();
  });

  it('PATCHes removed after Yes, and restores without asking', async () => {
    const dialog = create();
    await loadWith({ id: showId, name: 'Nightly', removed: false });
    await settle();
    dialog.model()!.removed = true;
    const done = dialog.save();
    const req = await expectSoon(patchUrl);
    expect(req.request.body).toEqual({ removed: true });
    req.flush(null, { status: 202, statusText: 'Accepted' });
    await done;
    expect(confirmOpen).toHaveBeenCalledTimes(1);

    const restore = create();
    await loadWith({ id: showId, name: 'Nightly', removed: true });
    await settle();
    restore.model()!.removed = false;
    const restored = restore.save();
    const restoreReq = await expectSoon(patchUrl);
    expect(restoreReq.request.body).toEqual({ removed: false });
    restoreReq.flush(null, { status: 202, statusText: 'Accepted' });
    await restored;
    expect(confirmOpen).toHaveBeenCalledTimes(1);
  });

  describe('Index removed (RPP #1606)', () => {
    it('shows the checkbox enabled to an admin on the Flags tab when Removed', async () => {
      const fixture = TestBed.createComponent(EditTvShowDialogComponent);
      fixture.detectChanges();
      await loadWith({ id: showId, name: 'Nightly', removed: true, indexRemoved: true });
      await settle();

      const text = await flagsTabText(fixture);

      expect(text).toContain('Index removed');
    });

    it('keeps Index removed visible but disabled when the show is not Removed (Admin)', async () => {
      const fixture = TestBed.createComponent(EditTvShowDialogComponent);
      fixture.detectChanges();
      await loadWith({ id: showId, name: 'Nightly', removed: false, indexRemoved: false });
      await settle();

      const text = await flagsTabText(fixture);

      expect(text).toContain('Removed');
      expect(text).toContain('Index removed');
    });

    it('hides the checkbox from a curator who is not an admin', async () => {
      roles.next(['Curator']);
      const fixture = TestBed.createComponent(EditTvShowDialogComponent);
      fixture.detectChanges();
      await loadWith({ id: showId, name: 'Nightly', removed: true, indexRemoved: true });
      await settle();

      const text = await flagsTabText(fixture);

      expect(text).toContain('Removed');
      expect(text).not.toContain('Index removed');
    });

    it('PATCHes indexRemoved true when toggled on, and false when cleared', async () => {
      const dialog = create();
      await loadWith({ id: showId, name: 'Nightly', removed: true, indexRemoved: null });
      await settle();
      dialog.model()!.indexRemoved = true;
      const done = dialog.save();
      const req = await expectSoon(patchUrl);
      expect(req.request.body).toEqual({ indexRemoved: true });
      req.flush(null, { status: 202, statusText: 'Accepted' });
      await done;

      const clear = create();
      await loadWith({ id: showId, name: 'Nightly', removed: true, indexRemoved: true });
      await settle();
      clear.model()!.indexRemoved = false;
      const cleared = clear.save();
      const clearReq = await expectSoon(patchUrl);
      expect(clearReq.request.body).toEqual({ indexRemoved: false });
      clearReq.flush(null, { status: 202, statusText: 'Accepted' });
      await cleared;
    });
  });

  it('offers the podcast dialog subject and language selects and PATCHes picked values', async () => {
    const dialog = create();
    await loadWith({ id: showId, name: 'Nightly', defaultSubject: 'Gone', ignoredSubjects: ['Sport'], language: null });
    await settle();
    expect(dialog.editor.defaultSubjects()).toEqual(['Gone', 'Arts', 'Sport']);
    expect(dialog.editor.filteredIgnoredSubjects(dialog.model())).toEqual(['Sport', 'Arts']);
    expect(dialog.editor.languages()).toEqual({ unset: 'No Language', fr: 'French' });
    const model = dialog.model()!;
    expect(model.language).toBe('unset');
    model.defaultSubject = 'Arts';
    model.ignoredSubjects = ['Sport', 'Arts'];
    model.language = 'fr';
    const done = dialog.save();
    const req = await expectSoon(patchUrl);
    expect(req.request.body).toEqual({ defaultSubject: 'Arts', ignoredSubjects: ['Sport', 'Arts'], language: 'fr' });
    req.flush(null, { status: 202, statusText: 'Accepted' });
    await done;
  });

  it('applies include-title and title regex presets like the podcast Regexs tab', async () => {
    const dialog = create();
    await loadWith({ id: showId, name: 'Nightly', indexAllEpisodes: true });
    await settle();
    const includePreset = dialog.editor.includeTitleRegexPresets().find(
      x => x.name === 'Exclude Introducing / You Might Also Like');
    expect(includePreset).toBeTruthy();
    dialog.editor.applyIncludeTitleRegexPreset(dialog.model(), includePreset!.pattern);
    expect(dialog.model()!.episodeIncludeTitleRegex).toBe(includePreset!.pattern);
    expect(dialog.model()!.indexAllEpisodes).toBe(false);
    dialog.editor.applyTitleRegexPreset(dialog.model(), "^(?'title'.*?)(?'suffix' \\| {podcastName})?$");
    expect(dialog.model()!.titleRegex).toBe("^(?'title'.*?)(?'suffix' \\| Nightly)?$");
  });

  it('clears identity fields', async () => {
    const dialog = create();
    await loadWith({
      id: showId,
      name: 'Nightly',
      imdbId: 'tt39398650',
      tmdbId: 255311,
      tvdbId: 321
    });
    await settle();
    dialog.clearIdentityField('imdbId');
    expect(dialog.model()!.imdbId).toBe('');
    expect(dialog.model()!.tmdbId).toBe('255311');
  });

  it('Look up fills blank show identity on the model without PATCH until Save', async () => {
    const dialog = create();
    await loadWith({ id: showId, name: 'Nightly', imdbId: null, tmdbId: null, tvdbId: null });
    await settle();
    const done = dialog.lookUpIdentity();
    const req = await expectSoon(lookupUrl);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toMatchObject({ kind: 'TvShow', title: 'Nightly' });
    req.flush({
      status: 'Matched',
      ids: { imdbId: 'tt0000099', tmdbId: 99, tvdbId: 88 }
    });
    await done;
    await settle();
    expect(dialog.model()!.imdbId).toBe('tt0000099');
    expect(dialog.model()!.tmdbId).toBe('99');
    expect(dialog.model()!.tvdbId).toBe('88');
    expect(dialog.identityLookupMessage()).toBe('Filled blank show identity. Save to keep.');
    expect(snackOpen).toHaveBeenCalledWith('Filled blank show identity. Save to keep.', 'Ok', { duration: 8000 });
    TestBed.inject(HttpTestingController).expectNone(patchUrl);
  });
});

describe('EditTvShowDialogComponent (TV show has no additional YouTube channels)', () => {
  const getUrl = new URL('/tvshow/Nightly', environment.api).toString();
  const patchUrl = new URL(`/tvshow/${showId}`, environment.api).toString();
  const subjectsUrl = new URL('/subjects', environment.api).toString();
  const languagesUrl = new URL('/languages', environment.api).toString();
  let close: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    close = vi.fn();
    const roles = new ReplaySubject<string[]>(1);
    roles.next(['Curator', 'Admin']);
    await TestBed.configureTestingModule({
      imports: [EditTvShowDialogComponent],
      providers: dialogProviders({ hub: 'tv', name: 'Nightly' }, close, vi.fn(), roles)
    }).compileComponents();
  });

  afterEach(() => TestBed.inject(HttpTestingController).verify());

  async function openTv(show: object): Promise<{ fixture: ComponentFixture<EditTvShowDialogComponent>; dialog: Internals }> {
    const fixture = TestBed.createComponent(EditTvShowDialogComponent);
    fixture.detectChanges();
    (await expectSoon(getUrl)).flush({ id: showId, name: 'Nightly', ...show });
    (await expectSoon(subjectsUrl)).flush([{ name: 'Arts' }]);
    (await expectSoon(languagesUrl)).flush({ en: 'English' });
    await settle();
    return { fixture, dialog: fixture.componentInstance as unknown as Internals };
  }

  it('does not render the additional channels section', async () => {
    const { fixture } = await openTv({ youTubeChannelId: 'UCsyntheticChannel000001' });
    await showTab(fixture, 'Details');
    expect((fixture.nativeElement as HTMLElement).querySelector('#additional-youtube-channels')).toBeNull();
  });

  it('shows the API Conflict message for a TV 409 rather than the generic error', async () => {
    const { dialog } = await openTv({ publisher: 'Net', spotifyId: 'spot1' });
    dialog.model()!.publisher = 'Network Two';
    const done = dialog.save();
    const apiMessage = "spotifyId 'spot1' is already used by eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee; URL submission could not tell them apart.";
    (await expectSoon(patchUrl)).flush(
      { message: apiMessage, ids: ['eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'] },
      { status: 409, statusText: 'Conflict' }
    );
    await done;
    expect(dialog.saveError()).toBe(true);
    expect(dialog.saveErrorMessage()).toBe(`Conflict: ${apiMessage} Nothing was changed.`);
    expect(close).not.toHaveBeenCalled();
  });

  it('does not send additionalYouTubeChannels or additionalYouTubeChannelIds when the GET carries a stray field', async () => {
    const extra = 'UCsyntheticChannel000002';
    const { dialog } = await openTv({
      publisher: 'Net',
      youTubeChannelId: 'UCsyntheticChannel000001',
      additionalYouTubeChannels: [{ youTubeChannelId: extra }],
      additionalYouTubeChannelIds: [extra]
    });
    expect('additionalYouTubeChannels' in dialog.model()!).toBe(false);
    dialog.model()!.publisher = 'Network Two';
    const done = dialog.save();
    const req = await expectSoon(patchUrl);
    expect(req.request.body).toEqual({ publisher: 'Network Two' });
    expect(req.request.body).not.toHaveProperty('additionalYouTubeChannels');
    expect(req.request.body).not.toHaveProperty('additionalYouTubeChannelIds');
    req.flush(null, { status: 202, statusText: 'Accepted' });
    await done;
    expect(close).toHaveBeenCalledWith({ updated: true });
  });
});
