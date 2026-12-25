import { HttpErrorResponse, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MATERIAL_ANIMATIONS } from '@angular/material/core';
import { MAT_DIALOG_DATA, MatDialog, MatDialogRef } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { Router } from '@angular/router';
import { of, Subject, throwError } from 'rxjs';
import { environment } from '../../environments/environment';
import { authInterceptor } from '../auth.interceptor';
import { AuthServiceWrapper } from '../auth-service-wrapper.class';
import { newPlayableLinkGroup } from '../playable-edit-form.util';
import { MoveEpisodeToFilmDialogComponent } from '../move-episode-to-film-dialog/move-episode-to-film-dialog.component';
import { MoveEpisodeToTvShowDialogComponent } from '../move-episode-to-tv-show-dialog/move-episode-to-tv-show-dialog.component';
import { announceNewsReportMove, EditNewsReportDialogComponent } from './edit-news-report-dialog.component';

const reportId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const outletId = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const api = (path: string) => new URL(path, environment.api).toString();
const archiveUrl = 'https://archive.org/details/synthetic-playable';
const iplayerUrl = 'https://www.bbc.co.uk/iplayer/episode/p0synth1/synthetic-playable';
const youtubeUrl = 'https://www.youtube.com/watch?v=synthetic01';

const synthetic = {
  id: reportId,
  title: 'Bulletin',
  description: 'Synthetic report',
  release: '2026-01-02',
  duration: '0:06:30',
  explicit: false,
  ignored: false,
  removed: false,
  posted: false,
  tweeted: false,
  blueskyPosted: false,
  subjects: ['Politics'],
  searchTerms: null,
  hashTag: null,
  language: null,
  guests: null,
  newsOrganisationId: outletId,
  newsOrganisationName: 'Desk',
  services: null as Record<string, { url?: string }> | null
};

describe('EditNewsReportDialogComponent', () => {
  let close: ReturnType<typeof vi.fn>;
  let openDialog: ReturnType<typeof vi.fn>;
  let openSnackBar: ReturnType<typeof vi.fn>;
  let snackAction: Subject<void>;
  let navigate: ReturnType<typeof vi.fn>;
  let fixture: ComponentFixture<EditNewsReportDialogComponent>;

  beforeEach(async () => {
    close = vi.fn();
    openDialog = vi.fn();
    snackAction = new Subject<void>();
    openSnackBar = vi.fn(() => ({ onAction: () => snackAction }));
    navigate = vi.fn(async () => true);
    await TestBed.configureTestingModule({
      imports: [EditNewsReportDialogComponent],
      providers: [
        provideZonelessChangeDetection(),
        // Tab bodies switch on animation end, which jsdom never fires.
        { provide: MATERIAL_ANIMATIONS, useValue: { animationsDisabled: true } },
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        { provide: MAT_DIALOG_DATA, useValue: { reportId } },
        { provide: MatDialogRef, useValue: { close } },
        { provide: MatSnackBar, useValue: { open: openSnackBar } },
        { provide: Router, useValue: { navigate } },
        { provide: AuthServiceWrapper, useValue: { authService: { getAccessTokenSilently: () => of('test-token') } } }
      ]
    })
      .overrideProvider(MatDialog, {
        useValue: { open: (...args: unknown[]) => (openDialog as unknown as (...a: unknown[]) => unknown)(...args) }
      })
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

  async function load(dto: object = synthetic) {
    fixture = TestBed.createComponent(EditNewsReportDialogComponent);
    fixture.detectChanges();
    (await expectSoon(api(`/newsreport/${reportId}`))).flush(dto);
    (await expectSoon(api('/subjects'))).flush([{ name: 'Politics' }, { name: 'Sport' }]);
    (await expectSoon(api('/people'))).flush([{ id: 'p1', name: 'Ann Example' }]);
    (await expectSoon(api('/languages'))).flush({ en: 'English', fr: 'French' });
    (await expectSoon(api(`/newsorganisation/${outletId}`))).flush({ id: outletId, name: 'Desk', defaultSubject: 'Politics' });
    await settle();
    fixture.detectChanges();
    // The news show control (inside the Catalogue tab, created with the form) lists the outlet's shows.
    if (environment.catalogueParentCuration.edit) {
      (await expectSoon(api(`/newsorganisation/${outletId}/shows`))).flush(outletShows);
      await settle();
      fixture.detectChanges();
    }
    return fixture.componentInstance;
  }

  it('loads the report, the outlet name and the episode-editor lookups into the tabbed form', async () => {
    const dialog = await load();
    expect(dialog.isLoading()).toBe(false);
    expect(dialog.parentName()).toBe('Desk');
    expect(dialog.defaultSubject()).toBe('Politics');
    expect(dialog.languages()).toEqual({ unset: 'English', fr: 'French' });
    expect(dialog.subjectNames()).toEqual(['Politics', 'Sport']);
    const tabs = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('[role="tab"]')).map((t) => t.textContent?.trim());
    expect(tabs).toEqual(['Details', 'Flags', 'Urls', 'Meta', 'Images', 'Also on YouTube', 'Guests', 'Catalogue']);
    expect((fixture.nativeElement as HTMLElement).querySelector('#parent-name')?.textContent).toBe('Desk');
  });

  it('takes a year on its own as the release and PATCHes it (RPP #2024)', async () => {
    const dialog = await load();
    dialog.form()!.patchValue({ release: '1979' });
    expect(dialog.form()!.valid).toBe(true);
    const saving = dialog.onSubmit();
    const patch = await expectSoon(api(`/newsreport/${reportId}`), 'PATCH');
    expect(patch.request.body).toEqual({ release: '1979' });
    patch.flush({}, { status: 202, statusText: 'Accepted' });
    await saving;
  });

  it('loads a year-only report as the year and sends nothing when untouched (RPP #2024)', async () => {
    const dialog = await load({ ...synthetic, release: '1979' });
    expect(dialog.form()!.controls.release.value).toBe('1979');
    await dialog.onSubmit();
    expect(close).toHaveBeenCalledWith(expect.objectContaining({ noChange: true }));
  });

  it('rejects a release that is neither a year nor a date (RPP #2024)', async () => {
    const dialog = await load();
    dialog.form()!.patchValue({ release: '05/1979' });
    expect(dialog.form()!.valid).toBe(false);
    await dialog.onSubmit();
    expect(close).not.toHaveBeenCalled();
  });

  it('PATCHes only the changed fields and closes with the response and outlet name', async () => {
    const dialog = await load();
    dialog.form()!.patchValue({ title: 'Bulletin two', subjects: ['Politics', 'Sport'], guests: ['Ann Example'], lang: 'fr', removed: true });
    const saving = dialog.onSubmit();
    const patch = await expectSoon(api(`/newsreport/${reportId}`), 'PATCH');
    expect(patch.request.body).toEqual({
      title: 'Bulletin two',
      removed: true,
      subjects: ['Politics', 'Sport'],
      guests: ['Ann Example'],
      language: 'fr'
    });
    patch.flush({ searchIndexerState: 'Executed' }, { status: 202, statusText: 'Accepted' });
    await saving;
    expect(close).toHaveBeenCalledWith({ updated: true, response: { searchIndexerState: 'Executed' }, parentName: 'Desk' });
  });

  it('PATCHes Urls edits as services on newsreport/{id}', async () => {
    const dialog = await load({
      ...synthetic,
      services: { internetArchive: { url: archiveUrl }, bbcIplayer: { url: iplayerUrl } }
    });
    const links = dialog.form()!.controls.links!;
    expect(links.getRawValue()).toEqual([
      { url: archiveUrl, image: '' },
      { url: iplayerUrl, image: '' }
    ]);
    links.removeAt(1);
    links.push(newPlayableLinkGroup(youtubeUrl));
    const saving = dialog.onSubmit();
    const patch = await expectSoon(api(`/newsreport/${reportId}`), 'PATCH');
    expect(patch.request.body).toEqual({
      services: {
        youtube: { url: youtubeUrl },
        bbcIplayer: { url: '', image: '' }
      }
    });
    patch.flush({ searchIndexerState: 'Executed' }, { status: 202, statusText: 'Accepted' });
    await saving;
    expect(close).toHaveBeenCalledWith({ updated: true, response: { searchIndexerState: 'Executed' }, parentName: 'Desk' });
  });

  it('PATCHes Images edits as services.*.image on newsreport/{id} while preserving url', async () => {
    const imageUrl = 'https://cdn.example.test/archive.jpg';
    const dialog = await load({
      ...synthetic,
      services: { internetArchive: { url: archiveUrl } }
    });
    dialog.form()!.controls.links!.at(0).controls.image.setValue(imageUrl);
    const saving = dialog.onSubmit();
    const patch = await expectSoon(api(`/newsreport/${reportId}`), 'PATCH');
    expect(patch.request.body).toEqual({
      services: {
        internetArchive: { image: imageUrl }
      }
    });
    patch.flush({ searchIndexerState: 'Executed' }, { status: 202, statusText: 'Accepted' });
    await saving;
  });

  it('does not send a stale additional YouTube list when an upload was added after the dialog opened', async () => {
    const loaded = {
      ...synthetic,
      additionalYouTube: [
        { youTubeId: 'GSIPAfDO_ec', url: 'https://www.youtube.com/watch?v=GSIPAfDO_ec', title: 'Manic', channelName: 'Desk' }
      ]
    };
    const dialog = await load(loaded);
    dialog.form()!.controls.additionalYouTube!.removeAt(0);
    const saving = dialog.onSubmit();
    (await expectSoon(api(`/newsreport/${reportId}`))).flush({
      ...loaded,
      additionalYouTube: [
        ...loaded.additionalYouTube,
        { youTubeId: 'VCRf_qazO9s', url: 'https://www.youtube.com/watch?v=VCRf_qazO9s', title: 'Later', channelName: 'Desk' }
      ]
    });
    await saving;
    expect(dialog.submitError()).toContain('added to this news report');
    expect(close).not.toHaveBeenCalled();
  });

  it('shows the close-and-reopen message when the report PATCH returns 409 for an unexpected YouTube id', async () => {
    const loaded = {
      ...synthetic,
      additionalYouTube: [
        { youTubeId: 'GSIPAfDO_ec', url: 'https://www.youtube.com/watch?v=GSIPAfDO_ec', title: 'Manic', channelName: 'Desk' }
      ]
    };
    const dialog = await load(loaded);
    dialog.form()!.controls.additionalYouTube!.removeAt(0);
    const saving = dialog.onSubmit();
    (await expectSoon(api(`/newsreport/${reportId}`))).flush(loaded);
    const patch = await expectSoon(api(`/newsreport/${reportId}`), 'PATCH');
    expect(patch.request.body).toEqual({
      additionalYouTube: [],
      expectedAdditionalYouTubeIds: ['GSIPAfDO_ec']
    });
    patch.flush({ unexpectedAdditionalYouTubeIds: ['VCRf_qazO9s'] }, { status: 409, statusText: 'Conflict' });
    await saving;
    expect(dialog.submitError()).toContain('added to this news report');
    expect(close).not.toHaveBeenCalled();
  });

  it('closes with noChange and sends nothing when the form is untouched', async () => {
    const dialog = await load();
    await dialog.onSubmit();
    expect(close).toHaveBeenCalledWith({ noChange: true, parentName: 'Desk' });
  });

  it('shows the API message on a 400 and keeps the dialog open', async () => {
    const dialog = await load();
    dialog.form()!.patchValue({ duration: 'nonsense' });
    const saving = dialog.onSubmit();
    (await expectSoon(api(`/newsreport/${reportId}`), 'PATCH'))
      .flush({ message: 'Invalid duration' }, { status: 400, statusText: 'Bad Request' });
    await saving;
    expect(dialog.submitError()).toBe('Invalid duration');
    expect(close).not.toHaveBeenCalled();
  });

  it('shows an error when the report cannot be loaded', async () => {
    fixture = TestBed.createComponent(EditNewsReportDialogComponent);
    fixture.detectChanges();
    (await expectSoon(api(`/newsreport/${reportId}`))).flush({ id: reportId }, { status: 404, statusText: 'Not Found' });
    // forkJoin cancels the other lookups on the first error.
    TestBed.inject(HttpTestingController).match(() => true);
    await settle();
    expect(fixture.componentInstance.isInError()).toBe(true);
  });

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
      const patch = await expectSoon(api(`/newsreport/${reportId}`), 'PATCH');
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
      (await expectSoon(api(`/newsreport/${reportId}`), 'PATCH'))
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

  function button(selector: string): HTMLButtonElement {
    const el = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>(selector);
    expect(el).not.toBeNull();
    return el!;
  }

  const outletShows = [{ id: 'show-1', name: 'Morning Show' }];

  const texts = (selector: string) =>
    Array.from((fixture.nativeElement as HTMLElement).querySelectorAll(selector)).map((e) => (e.textContent ?? '').trim());

  /** Clicks the Catalogue tab header and waits for its lazy body to render. */
  async function openCatalogueTab() {
    fixture.detectChanges();
    const tab = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>('[role="tab"]'))
      .find((t) => (t.textContent ?? '').trim() === 'Catalogue');
    expect(tab).toBeTruthy();
    tab!.click();
    for (let i = 0; i < 5; i++) {
      fixture.detectChanges();
      await fixture.whenStable();
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    fixture.detectChanges();
  }

  /** A move button, which lives on the Catalogue tab. */
  async function catalogueButton(selector: string): Promise<HTMLButtonElement> {
    await openCatalogueTab();
    return button(`.catalogue-actions ${selector}`);
  }

  it('puts Move to TV show and Move to film on a last Catalogue tab, not under the tabs', async () => {
    await load();
    const root = fixture.nativeElement as HTMLElement;
    // Nothing catalogue-related renders outside the tab group until the tab is opened.
    expect(root.querySelector('.catalogue-actions')).toBeNull();
    await openCatalogueTab();
    expect(texts('.catalogue-actions button')).toEqual(['Move to TV show', 'Move to film']);
    expect(texts('.catalogue-confirm-note')).toEqual(['Each one asks you to confirm first.']);
    const actions = root.querySelector('.catalogue-actions')!;
    expect(actions.closest('mat-tab-group')).not.toBeNull();
    expect(actions.closest('form#edit')).not.toBeNull();
    for (const b of Array.from(root.querySelectorAll<HTMLButtonElement>('.catalogue-actions button'))) {
      expect(b.type).toBe('button');
      const hint = root.querySelector(`#${b.getAttribute('aria-describedby')}`);
      expect(hint?.classList.contains('catalogue-hint')).toBe(true);
    }
  });

  it('shows the news show control on the Catalogue tab, for this report and its outlet', async () => {
    await load();
    await openCatalogueTab();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('app-news-show-move')).not.toBeNull();
    expect(root.querySelector('.news-show-organisation')?.textContent).toContain('Desk');
    expect(Array.from(root.querySelectorAll<HTMLOptionElement>('select.news-show-select option')).map((o) => o.textContent?.trim()))
      .toEqual(['Choose a show', 'Morning Show']);
  });

  it('after a show move GETs the report again and binds that body, not the 202 outcome', async () => {
    const dialog = await load();
    await openCatalogueTab();
    const root = fixture.nativeElement as HTMLElement;
    const select = root.querySelector<HTMLSelectElement>('select.news-show-select')!;
    select.value = 'show-1';
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    root.querySelector<HTMLButtonElement>('button.move-to-news-show')!.click();
    (await expectSoon(api('/newsshow/show-1/reports/move'), 'POST')).flush(
      { targetNewsShowId: 'show-1', targetNewsShowName: 'Morning Show', movedReportIds: [reportId], alreadyMovedReportIds: [], notFoundReportIds: [], conflictReportIds: [] },
      { status: 202, statusText: 'Accepted' });
    (await expectSoon(api(`/newsreport/${reportId}`))).flush({ ...synthetic, title: 'Bulletin refreshed' });
    await settle();
    expect((dialog as unknown as { original: { title: string } }).original.title).toBe('Bulletin refreshed');
    expect(close).not.toHaveBeenCalled();
  });

  it('shows the current news show by name on open and enables Return to desk for a report on a show', async () => {
    await load({ ...synthetic, newsShowId: 'show-1', newsShowName: 'Morning Show' });
    await openCatalogueTab();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('.news-show-current')?.textContent?.trim()).toBe('Current show: Morning Show');
    expect(root.querySelector<HTMLButtonElement>('button.return-to-desk')!.disabled).toBe(false);
  });

  it('still re-reads the report when the curator leaves the tab before the 202, and holds Submit, Close and the moves (website #838)', async () => {
    const dialog = await load();
    await openCatalogueTab();
    const select = (fixture.nativeElement as HTMLElement).querySelector('.news-show-select') as HTMLSelectElement;
    select.value = outletShows[0].id;
    select.dispatchEvent(new Event('change'));
    await settle();
    fixture.detectChanges();
    button('.move-to-news-show').click();
    const post = await expectSoon(api(`/newsshow/${outletShows[0].id}/reports/move`), 'POST');
    (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('[role="tab"]')!.click();
    await settle();
    fixture.detectChanges();

    const actions = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>('mat-dialog-actions button'));
    expect(actions.map((b) => b.disabled)).toEqual([true, true]);
    expect(button('.move-to-tv-show').disabled).toBe(true);
    expect(button('.move-to-film').disabled).toBe(true);
    await dialog.onSubmit();
    dialog.close();
    expect(close).not.toHaveBeenCalled();

    post.flush({ movedReportIds: [reportId] }, { status: 202, statusText: 'Accepted' });
    await settle();
    (await expectSoon(api(`/newsreport/${reportId}`))).flush(synthetic);
    await settle();
    dialog.close();
    expect(close).toHaveBeenCalledWith({ updated: true, parentName: 'Desk' });
  });

  it('shows the desk state and disables Return to desk for a report with no news show', async () => {
    await load();
    await openCatalogueTab();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('.news-show-current')?.textContent?.trim()).toBe('Current show: None (on the desk)');
    expect(root.querySelector<HTMLButtonElement>('button.return-to-desk')!.disabled).toBe(true);
  });

  it('after a move shows the show from the re-fetched report, not the 202 outcome', async () => {
    await load();
    await openCatalogueTab();
    const root = fixture.nativeElement as HTMLElement;
    const select = root.querySelector<HTMLSelectElement>('select.news-show-select')!;
    select.value = 'show-1';
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    root.querySelector<HTMLButtonElement>('button.move-to-news-show')!.click();
    (await expectSoon(api('/newsshow/show-1/reports/move'), 'POST')).flush(
      { targetNewsShowId: 'show-1', targetNewsShowName: 'Outcome Name', movedReportIds: [reportId], alreadyMovedReportIds: [], notFoundReportIds: [], conflictReportIds: [] },
      { status: 202, statusText: 'Accepted' });
    (await expectSoon(api(`/newsreport/${reportId}`))).flush({ ...synthetic, newsShowId: 'show-1', newsShowName: 'Morning Show' });
    await settle();
    fixture.detectChanges();
    expect(root.querySelector('.news-show-current')?.textContent?.trim()).toBe('Current show: Morning Show');
    expect(root.querySelector<HTMLButtonElement>('button.return-to-desk')!.disabled).toBe(false);
  });

  it('shows no Catalogue tab when parent-entity curation is off', async () => {
    const flags = environment.catalogueParentCuration;
    environment.catalogueParentCuration = { ...flags, edit: false };
    try {
      await load();
      const tabs = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('[role="tab"]')).map((t) => t.textContent?.trim());
      expect(tabs).toEqual(['Details', 'Flags', 'Urls', 'Meta', 'Images', 'Also on YouTube', 'Guests']);
      expect((fixture.nativeElement as HTMLElement).querySelector('.catalogue-actions')).toBeNull();
    } finally {
      environment.catalogueParentCuration = flags;
    }
  });

  it('Move to TV show opens the move dialog for this news report and sends nothing itself', async () => {
    await load();
    openDialog.mockReturnValue({ afterClosed: () => of({ moved: false }) });

    (await catalogueButton('.move-to-tv-show')).click();

    expect(openDialog).toHaveBeenCalledTimes(1);
    const [component, config] = openDialog.mock.calls[0];
    expect(component).toBe(MoveEpisodeToTvShowDialogComponent);
    expect(config.data).toMatchObject({
      newsReportId: reportId,
      episodeId: reportId,
      podcastId: outletId,
      podcastName: 'Desk',
      episodeTitle: 'Bulletin',
      release: '2026-01-02',
      hasUnsavedChanges: false
    });
    expect(close).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
  });

  it('after a TV show move closes as moved, announces it and opens the TV episode page', async () => {
    await load();
    openDialog.mockReturnValue({
      afterClosed: () => of({ moved: true, tvShowId: 'show-1', tvShowName: 'Synthetic Show', episodeId: reportId, createdShow: true })
    });

    (await catalogueButton('.move-to-tv-show')).click();

    expect(close).toHaveBeenCalledWith({ moved: true, parentName: 'Desk' });
    expect(openSnackBar).toHaveBeenCalledWith('Moved to new TV show', 'Ok', { duration: 10000 });
    expect(navigate).toHaveBeenCalledTimes(1);
  });

  it('after a film move that empties the outlet offers Retire, which PATCHes the outlet removed', async () => {
    await load();
    openDialog.mockReturnValue({
      afterClosed: () => of({ moved: true, filmId: reportId, name: 'Bulletin', emptiedNewsOrganisationId: outletId })
    });

    (await catalogueButton('.move-to-film')).click();

    expect(openDialog.mock.calls[0][0]).toBe(MoveEpisodeToFilmDialogComponent);
    expect(openDialog.mock.calls[0][1].data).toMatchObject({ newsReportId: reportId, episodeTitle: 'Bulletin' });
    expect(close).toHaveBeenCalledWith({ moved: true, parentName: 'Desk' });
    expect(openSnackBar).toHaveBeenCalledWith('Moved to film. Desk has no reports left.', 'Retire', { duration: 20000 });
    expect(navigate).toHaveBeenCalledTimes(1);
    TestBed.inject(HttpTestingController).expectNone(api(`/newsorganisation/${outletId}`));

    snackAction.next();
    const patch = await expectSoon(api(`/newsorganisation/${outletId}`), 'PATCH');
    expect(patch.request.body).toEqual({ removed: true });
    patch.flush(null, { status: 202, statusText: 'Accepted' });
    await settle();
    expect(openSnackBar).toHaveBeenLastCalledWith('Desk retired', 'Ok', { duration: 5000 });
  });

  it('when Retire hits a 404 (stale id or already removed) says there is nothing left to do', async () => {
    await load();
    openDialog.mockReturnValue({
      afterClosed: () => of({ moved: true, filmId: reportId, name: 'Bulletin', emptiedNewsOrganisationId: outletId })
    });
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    (await catalogueButton('.move-to-film')).click();
    snackAction.next();
    const patch = await expectSoon(api(`/newsorganisation/${outletId}`), 'PATCH');
    expect(patch.request.body).toEqual({ removed: true });
    patch.flush({ message: 'Not found' }, { status: 404, statusText: 'Not Found' });
    await settle();
    expect(openSnackBar).toHaveBeenLastCalledWith('Desk was already removed or no longer exists', 'Ok', { duration: 10000 });
  });

  it('does nothing when the move dialog is cancelled', async () => {
    await load();
    openDialog.mockReturnValue({ afterClosed: () => of({ moved: false }) });

    (await catalogueButton('.move-to-film')).click();

    expect(close).not.toHaveBeenCalled();
    expect(openSnackBar).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
  });
});

describe('announceNewsReportMove', () => {
  it('just announces the move when the outlet still has reports', () => {
    const open = vi.fn();
    const patchCatalogueParent = vi.fn();

    announceNewsReportMove({ open } as never, { patchCatalogueParent } as never, 'Moved to TV show', null, 'Desk');

    expect(open).toHaveBeenCalledWith('Moved to TV show', 'Ok', { duration: 10000 });
    expect(patchCatalogueParent).not.toHaveBeenCalled();
  });

  it('reports a failed retire (non-404) and leaves the outlet alone otherwise', () => {
    const action = new Subject<void>();
    const open = vi.fn(() => ({ onAction: () => action }));
    const patchCatalogueParent = vi.fn(() => throwError(() => new Error('synthetic')));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    announceNewsReportMove({ open } as never, { patchCatalogueParent } as never, 'Moved to film', 'outlet-1', '');

    expect(open).toHaveBeenCalledWith('Moved to film. The news organisation has no reports left.', 'Retire', { duration: 20000 });
    expect(patchCatalogueParent).not.toHaveBeenCalled();
    action.next();
    expect(patchCatalogueParent).toHaveBeenCalledWith('news', 'outlet-1', { removed: true });
    expect(open).toHaveBeenLastCalledWith('Could not retire the news organisation', 'Ok', { duration: 10000 });
  });

  it('tells the curator a stale or already-removed outlet (404) needs nothing more', () => {
    const action = new Subject<void>();
    const open = vi.fn(() => ({ onAction: () => action }));
    const patchCatalogueParent = vi.fn(() => throwError(() => new HttpErrorResponse({ status: 404, statusText: 'Not Found' })));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    announceNewsReportMove({ open } as never, { patchCatalogueParent } as never, 'Moved to film', 'outlet-1', 'Desk');

    action.next();
    expect(patchCatalogueParent).toHaveBeenCalledWith('news', 'outlet-1', { removed: true });
    expect(open).toHaveBeenLastCalledWith('Desk was already removed or no longer exists', 'Ok', { duration: 10000 });
    expect(open).not.toHaveBeenCalledWith('Could not retire Desk', 'Ok', { duration: 10000 });
  });
});

describe('EditNewsReportDialogComponent un-tweet fallback (RPP#1936, playable base)', () => {
  let close: ReturnType<typeof vi.fn>;
  let openDialog: ReturnType<typeof vi.fn>;
  let fixture: ComponentFixture<EditNewsReportDialogComponent>;

  beforeEach(async () => {
    close = vi.fn();
    openDialog = vi.fn();
    await TestBed.configureTestingModule({
      imports: [EditNewsReportDialogComponent],
      providers: [
        provideZonelessChangeDetection(),
        { provide: MATERIAL_ANIMATIONS, useValue: { animationsDisabled: true } },
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        { provide: MAT_DIALOG_DATA, useValue: { reportId } },
        { provide: MatDialogRef, useValue: { close } },
        { provide: MatSnackBar, useValue: { open: vi.fn(() => ({ onAction: () => new Subject<void>() })) } },
        { provide: Router, useValue: { navigate: vi.fn() } },
        { provide: AuthServiceWrapper, useValue: { authService: { getAccessTokenSilently: () => of('test-token') } } }
      ]
    })
      .overrideProvider(MatDialog, { useValue: { open: (...args: unknown[]) => (openDialog as unknown as (...a: unknown[]) => unknown)(...args) } })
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

  async function saveUnTweet(patchResponse: object) {
    fixture = TestBed.createComponent(EditNewsReportDialogComponent);
    fixture.detectChanges();
    (await expectSoon(api(`/newsreport/${reportId}`))).flush({ ...synthetic, tweeted: true });
    (await expectSoon(api('/subjects'))).flush([{ name: 'Politics' }]);
    (await expectSoon(api('/people'))).flush([]);
    (await expectSoon(api('/languages'))).flush({ en: 'English' });
    (await expectSoon(api(`/newsorganisation/${outletId}`))).flush({ id: outletId, name: 'Desk', defaultSubject: 'Politics' });
    for (let i = 0; i < 15; i++) { await Promise.resolve(); }
    fixture.detectChanges();
    (await expectSoon(api(`/newsorganisation/${outletId}/shows`))).flush([]);
    const dialog = fixture.componentInstance;
    dialog.form()!.patchValue({ tweeted: false });
    const saving = dialog.onSubmit();
    const patch = await expectSoon(api(`/newsreport/${reportId}`), 'PATCH');
    expect(patch.request.body).toEqual({ tweeted: false });
    patch.flush(patchResponse, { status: 202, statusText: 'Accepted' });
    await saving;
  }

  it('opens the Delete manually dialog after the save when X blocked the tweet delete, then closes resolved when marked', async () => {
    openDialog.mockReturnValue({ afterClosed: () => of({ markedUnTweeted: true, episode: { id: reportId } }) });
    await saveUnTweet({ tweetDeleted: false, tweetDeleteFailure: 'TooManyRequests', tweetPostId: '77', blueskyPostDeleted: null, searchIndexerState: 'Executed' });

    expect(openDialog).toHaveBeenCalledTimes(1);
    expect(openDialog.mock.calls[0][1].data).toEqual({ episodeId: reportId, tweetDeleteFailure: 'TooManyRequests', tweetPostId: '77' });
    expect(close).toHaveBeenCalledWith({
      updated: true,
      response: { tweetDeleted: null, blueskyPostDeleted: null, searchIndexerState: 'Executed' },
      parentName: 'Desk'
    });
  });

  it('still closes as saved, with the original response, when the fallback dialog cannot open', async () => {
    openDialog.mockImplementation(() => { throw new Error('dialog failed'); });
    const response = { tweetDeleted: false, tweetDeleteFailure: 'Failed', blueskyPostDeleted: null, searchIndexerState: 'Executed' };
    await saveUnTweet(response);
    expect(close).toHaveBeenCalledWith({ updated: true, response, parentName: 'Desk' });
    expect(fixture.componentInstance.submitError()).toBe('');
  });

  it('closes with the failure kept when the curator dismisses the fallback', async () => {
    openDialog.mockReturnValue({ afterClosed: () => of({ closed: true }) });
    const response = { tweetDeleted: false, tweetDeleteFailure: 'Failed', blueskyPostDeleted: null, searchIndexerState: 'Executed' };
    await saveUnTweet(response);
    expect(close).toHaveBeenCalledWith({ updated: true, response, parentName: 'Desk' });
  });
});
