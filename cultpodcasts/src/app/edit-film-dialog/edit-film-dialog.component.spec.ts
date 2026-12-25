import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialog, MatDialogRef } from '@angular/material/dialog';
import { of } from 'rxjs';
import { environment } from '../../environments/environment';
import { authInterceptor } from '../auth.interceptor';
import { AuthServiceWrapper } from '../auth-service-wrapper.class';
import { EditFilmDialogComponent } from './edit-film-dialog.component';
import { staleTrailersMessage } from '../trailer';

const filmId = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
const api = (path: string) => new URL(path, environment.api).toString();

/** Synthetic `film/{id}` GET: publisher fields (name, publisher, defaultSubject) + playable fields, no title. */
const synthetic = {
  id: filmId,
  name: 'One Off',
  publisher: 'Example Pictures',
  description: 'A synthetic film',
  language: null,
  removed: false,
  twitterHandle: '',
  hashTag: null,
  searchTerms: null,
  defaultSubject: 'Arts',
  imdbId: 'tt0000002',
  tmdbId: null,
  release: '1999',
  duration: '1:42:00',
  explicit: false,
  ignored: false,
  posted: false,
  tweeted: true,
  blueskyPosted: true,
  subjects: ['Arts'],
  guests: null,
  services: null
};

describe('EditFilmDialogComponent', () => {
  let close: ReturnType<typeof vi.fn>;
  let fixture: ComponentFixture<EditFilmDialogComponent>;

  beforeEach(async () => {
    close = vi.fn();
    await TestBed.configureTestingModule({
      imports: [EditFilmDialogComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        { provide: MAT_DIALOG_DATA, useValue: { filmId } },
        { provide: MatDialogRef, useValue: { close } },
        { provide: AuthServiceWrapper, useValue: { authService: { getAccessTokenSilently: () => of('test-token') } } }
      ]
    })
      .overrideProvider(MatDialog, { useValue: { open: vi.fn() } })
      .compileComponents();
  });

  afterEach(() => TestBed.inject(HttpTestingController).verify());

  async function expectSoon(url: string, method = 'GET') {
    const http = TestBed.inject(HttpTestingController);
    for (let i = 0; i < 30; i++) {
      const hits = http.match((r) => r.urlWithParams === url && r.method === method);
      if (hits.length === 1) {
        return hits[0];
      }
      await Promise.resolve();
    }
    return http.expectOne((r) => r.urlWithParams === url && r.method === method);
  }

  async function settle() {
    for (let i = 0; i < 15; i++) {
      await Promise.resolve();
    }
  }

  describe('saving indicator and double-submit guard (#802)', () => {
    const q = <T extends Element>(selector: string) => (fixture.nativeElement as HTMLElement).querySelector<T>(selector);
    const submitButton = () => Array.from((fixture.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>('mat-dialog-actions button'))
      .find((b) => b.textContent?.trim() === 'Submit')!;
    const closeButton = () => Array.from((fixture.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>('mat-dialog-actions button'))
      .find((b) => b.textContent?.trim() === 'Close')!;

    it('shows Saving, marks the dialog busy and blocks Submit, Close and a second PATCH while the save is in flight', async () => {
      const dialog = await load();
      expect(q('[role="status"]')?.textContent?.trim()).toBe('');
      expect(q('mat-dialog-content')?.getAttribute('aria-busy')).toBe('false');
      dialog.form()!.patchValue({ explicit: true });
      const saving = dialog.onSubmit();
      const patch = await expectSoon(api(`/film/${filmId}`), 'PATCH');
      fixture.detectChanges();
      expect(q('[role="status"]')?.textContent).toContain('Saving');
      expect(q('[role="status"] mat-spinner')).not.toBeNull();
      expect(q('mat-dialog-content')?.getAttribute('aria-busy')).toBe('true');
      expect(submitButton().disabled).toBe(true);
      expect(closeButton().disabled).toBe(true);
      await dialog.onSubmit();
      expect(TestBed.inject(HttpTestingController).match((r) => r.method === 'PATCH')).toHaveLength(0);
      patch.flush({ searchIndexerState: 'Executed' }, { status: 202, statusText: 'Accepted' });
      await saving;
      expect(close).toHaveBeenCalledWith(expect.objectContaining({ updated: true }));
    });

    it('clears the indicator on an error, re-enables Submit and Close and moves focus to the alert', async () => {
      const dialog = await load();
      dialog.form()!.patchValue({ explicit: true });
      const saving = dialog.onSubmit();
      (await expectSoon(api(`/film/${filmId}`), 'PATCH'))
        .flush({ message: 'Rejected for test' }, { status: 400, statusText: 'Bad Request' });
      await saving;
      fixture.detectChanges();
      await fixture.whenStable();
      expect(q('[role="status"]')?.textContent?.trim()).toBe('');
      expect(q('mat-dialog-content')?.getAttribute('aria-busy')).toBe('false');
      expect(submitButton().disabled).toBe(false);
      expect(closeButton().disabled).toBe(false);
      const alert = q<HTMLElement>('[role="alert"]');
      expect(alert?.textContent).toContain('Rejected for test');
      expect(document.activeElement).toBe(alert);
      expect(close).not.toHaveBeenCalled();
    });
  });

  async function load(dto: object = synthetic) {
    fixture = TestBed.createComponent(EditFilmDialogComponent);
    fixture.detectChanges();
    (await expectSoon(api(`/film/${filmId}`))).flush(dto);
    (await expectSoon(api('/subjects'))).flush([{ name: 'Arts' }, { name: 'Sport' }]);
    (await expectSoon(api('/people'))).flush([{ id: 'p1', name: 'Ann Example' }]);
    (await expectSoon(api('/languages'))).flush({ en: 'English', fr: 'French' });
    // A film has no parent: no /newsorganisation or /tvshow lookup (verify() fails on a stray request).
    await settle();
    fixture.detectChanges();
    return fixture.componentInstance;
  }

  function element(): HTMLElement {
    return fixture.nativeElement as HTMLElement;
  }

  it('loads the film into the tabbed form: read-only name, publisher, its own default subject, Identity tab', async () => {
    const dialog = await load();
    expect(dialog.isLoading()).toBe(false);
    expect(dialog.parentName()).toBe('One Off');
    expect(dialog.defaultSubject()).toBe('Arts');
    expect(dialog.languages()).toEqual({ unset: 'English', fr: 'French' });
    const tabs = Array.from(element().querySelectorAll('[role="tab"]')).map((t) => t.textContent?.trim());
    expect(tabs).toEqual(['Details', 'Flags', 'Urls', 'Meta', 'Images', 'Trailers', 'Also on YouTube', 'Guests', 'Identity']);
    expect(element().querySelector('h2')?.textContent).toBe('Edit Film');
    expect(element().querySelector('#parent-name')).toBeNull();
    const name = element().querySelector<HTMLInputElement>('#film-name');
    expect(name?.value).toBe('One Off');
    expect(name?.disabled).toBe(true);
    const form = dialog.form()!;
    expect(form.controls.title.disabled).toBe(true);
    expect(form.controls.publisher?.value).toBe('Example Pictures');
    expect(form.controls.imdbId?.value).toBe('tt0000002');
    expect(form.controls.tvdbId).toBeUndefined();
    expect(form.controls.release.value).toBe('1999');
    expect(form.valid).toBe(true);
  });

  it('PATCHes film/{id} with only the changed fields, never a title, and closes with the film name', async () => {
    const dialog = await load();
    const form = dialog.form()!;
    form.controls.title.setValue('Renamed attempt');
    form.patchValue({
      publisher: ' Other Pictures ',
      release: '1999-05-01',
      subjects: ['Arts', 'Sport'],
      guests: ['Ann Example'],
      tweeted: false,
      blueskyPosted: false,
      imdbId: ''
    });
    const saving = dialog.onSubmit();
    const patch = await expectSoon(api(`/film/${filmId}`), 'PATCH');
    expect(patch.request.body).toEqual({
      release: '1999-05-01',
      tweeted: false,
      blueskyPosted: false,
      subjects: ['Arts', 'Sport'],
      guests: ['Ann Example'],
      publisher: 'Other Pictures',
      imdbId: ''
    });
    expect('title' in patch.request.body).toBe(false);
    patch.flush({ searchIndexerState: 'Executed' }, { status: 202, statusText: 'Accepted' });
    await saving;
    expect(close).toHaveBeenCalledWith({ updated: true, response: { searchIndexerState: 'Executed' }, parentName: 'One Off' });
  });

  const trailered = {
    ...synthetic,
    services: { internetArchive: { url: 'https://archive.org/details/synthetic-film' } },
    trailers: [
      { id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', title: 'Synthetic Teaser', url: 'https://www.youtube.com/watch?v=synthetic01', duration: '0:02:11' },
      { id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', title: 'Synthetic Clip', url: 'https://www.youtube.com/watch?v=synthetic02', duration: '0:00:45' }
    ]
  };

  it('does not send a stale trailers list when a trailer was attached after the dialog opened', async () => {
    const dialog = await load(trailered);
    dialog.form()!.controls.trailers!.removeAt(1);
    const saving = dialog.onSubmit();
    (await expectSoon(api(`/film/${filmId}`))).flush({
      ...trailered,
      trailers: [
        ...trailered.trailers,
        { id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', title: 'Synthetic New Teaser', url: 'https://www.youtube.com/watch?v=synthetic03', duration: '0:01:00' }
      ]
    });
    await saving;
    // No PATCH (verify() in afterEach fails on one), the dialog stays open and says why.
    expect(dialog.submitError()).toBe(staleTrailersMessage(1, 'film'));
    expect(close).not.toHaveBeenCalled();
  });

  it('PATCHes the IMDb / TMDB ids, links and trailers it edits', async () => {
    const dialog = await load(trailered);
    const form = dialog.form()!;
    form.controls.imdbId!.setValue('');
    form.controls.tmdbId!.setValue('99');
    form.controls.links!.at(0).controls.url.setValue('https://archive.org/details/synthetic-film-restored');
    form.controls.trailers!.removeAt(1);
    form.controls.trailers!.at(0).controls.title.setValue('Synthetic Trailer');
    const saving = dialog.onSubmit();
    // A trailers change re-reads the film first; it has no trailer the dialog did not load.
    (await expectSoon(api(`/film/${filmId}`))).flush(trailered);
    const patch = await expectSoon(api(`/film/${filmId}`), 'PATCH');
    expect(patch.request.body).toEqual({
      imdbId: '',
      tmdbId: 99,
      services: { internetArchive: { url: 'https://archive.org/details/synthetic-film-restored' } },
      trailers: [{ id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', title: 'Synthetic Trailer' }],
      expectedTrailerIds: [
        'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
        'dddddddd-dddd-4ddd-8ddd-dddddddddddd'
      ]
    });
    patch.flush({}, { status: 202, statusText: 'Accepted' });
    await saving;
  });

  it('shows the posted marks of the film it loaded and leaves them out of the PATCH (RPP #1903)', async () => {
    const [teaser, clip] = trailered.trailers;
    const posted = { ...trailered, trailers: [{ ...teaser, tweeted: true, blueskyPosted: true }, clip] };
    const dialog = await load(posted);
    const rows = dialog.form()!.controls.trailers!;
    expect(rows.at(0).posted).toEqual({ tweeted: true, blueskyPosted: true });
    rows.at(0).controls.title.setValue('Synthetic Trailer');
    const saving = dialog.onSubmit();
    (await expectSoon(api(`/film/${filmId}`))).flush(posted);
    const patch = await expectSoon(api(`/film/${filmId}`), 'PATCH');
    expect((patch.request.body as { trailers: unknown[] }).trailers).toEqual([
      { id: teaser.id, title: 'Synthetic Trailer' },
      { id: clip.id, title: clip.title }
    ]);
    patch.flush({}, { status: 202, statusText: 'Accepted' });
    await saving;
  });

  it('closes with noChange and sends nothing when the form is untouched', async () => {
    const dialog = await load();
    await dialog.onSubmit();
    expect(close).toHaveBeenCalledWith({ noChange: true, parentName: 'One Off' });
  });

  it('rejects a release that is neither a year nor a date before saving', async () => {
    const dialog = await load();
    dialog.form()!.patchValue({ release: '05/1999' });
    expect(dialog.form()!.valid).toBe(false);
    await dialog.onSubmit();
    expect(close).not.toHaveBeenCalled();
  });

  it('shows the close-and-reopen message when the film PATCH returns 409 for a trailer the editor did not list', async () => {
    const dialog = await load(trailered);
    dialog.form()!.controls.trailers!.at(0).controls.title.setValue('Synthetic Trailer');
    const saving = dialog.onSubmit();
    (await expectSoon(api(`/film/${filmId}`))).flush(trailered);
    const patch = await expectSoon(api(`/film/${filmId}`), 'PATCH');
    expect(patch.request.body).toMatchObject({
      expectedTrailerIds: [
        'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
        'dddddddd-dddd-4ddd-8ddd-dddddddddddd'
      ]
    });
    patch.flush(
      { unexpectedTrailerIds: ['cccccccc-cccc-4ccc-8ccc-cccccccccccc'] },
      { status: 409, statusText: 'Conflict' }
    );
    await saving;
    expect(dialog.submitError()).toBe(staleTrailersMessage(1, 'film'));
    expect(close).not.toHaveBeenCalled();
  });

  it('shows the server uniqueness message when the film PATCH returns 409 with no unexpected trailer or YouTube ids', async () => {
    const dialog = await load();
    dialog.form()!.patchValue({ duration: '1:02:03' });
    const saving = dialog.onSubmit();
    const patch = await expectSoon(api(`/film/${filmId}`), 'PATCH');
    const message = "YouTube 'GSIPAfDO_ec' is already on Film 11111111-1111-4111-8111-111111111111.";
    patch.flush(
      {
        message,
        unexpectedTrailerIds: [],
        unexpectedAdditionalYouTubeIds: []
      },
      { status: 409, statusText: 'Conflict' }
    );
    await saving;
    expect(dialog.submitError()).toBe(message);
    expect(close).not.toHaveBeenCalled();
  });

  it('says the film no longer exists when the save returns 404, and keeps the dialog open', async () => {
    const dialog = await load();
    dialog.form()!.patchValue({ duration: '1:02:03' });
    const saving = dialog.onSubmit();
    (await expectSoon(api(`/film/${filmId}`), 'PATCH'))
      .flush({ message: 'not found' }, { status: 404, statusText: 'Not Found' });
    await saving;
    expect(dialog.submitError()).toBe('This film no longer exists');
    expect(close).not.toHaveBeenCalled();
  });

  it('shows the API message on a 400 and keeps the dialog open', async () => {
    const dialog = await load();
    dialog.form()!.patchValue({ duration: 'nonsense' });
    const saving = dialog.onSubmit();
    (await expectSoon(api(`/film/${filmId}`), 'PATCH'))
      .flush({ message: 'Invalid duration' }, { status: 400, statusText: 'Bad Request' });
    await saving;
    expect(dialog.submitError()).toBe('Invalid duration');
    expect(close).not.toHaveBeenCalled();
  });

  it('shows an error when the film cannot be loaded', async () => {
    fixture = TestBed.createComponent(EditFilmDialogComponent);
    fixture.detectChanges();
    (await expectSoon(api(`/film/${filmId}`))).flush({ id: filmId }, { status: 404, statusText: 'Not Found' });
    TestBed.inject(HttpTestingController).match(() => true);
    await settle();
    expect(fixture.componentInstance.isInError()).toBe(true);
  });
});
