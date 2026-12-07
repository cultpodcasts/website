import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MATERIAL_ANIMATIONS } from '@angular/material/core';
import { MAT_DIALOG_DATA, MatDialog, MatDialogRef } from '@angular/material/dialog';
import { provideRouter } from '@angular/router';
import { BehaviorSubject, of, Subject } from 'rxjs';
import { environment } from '../../environments/environment';
import { AuthServiceWrapper } from '../auth-service-wrapper.class';
import { MoveEpisodeToFilmDialogComponent } from '../move-episode-to-film-dialog/move-episode-to-film-dialog.component';
import { AttachTrailerDialogComponent } from '../attach-trailer-dialog/attach-trailer-dialog.component';
import { AttachTvShowTrailerDialogComponent } from '../attach-tv-show-trailer-dialog/attach-tv-show-trailer-dialog.component';
import { MoveEpisodeToTvShowDialogComponent } from '../move-episode-to-tv-show-dialog/move-episode-to-tv-show-dialog.component';
import { MergeDuplicateEpisodesDialogComponent } from '../merge-duplicate-episodes-dialog/merge-duplicate-episodes-dialog.component';
import { MoveEpisodeToPodcastDialogComponent } from '../move-episode-to-podcast-dialog/move-episode-to-podcast-dialog.component';
import { EditEpisodeDialogComponent } from './edit-episode-dialog.component';
import { addAdditionalUrlControl } from '../episode-form.util';
import { ApprovalStatusDto } from '@cultpodcasts/contracts';
import { Person } from '../person.interface';

const podcastId = '4d3c2b1a-0f9e-4d8c-8b7a-6f5e4d3c2b1a';
const episodeId = '8f7e6d5c-4b3a-4291-8e7d-6c5b4a392817';
const api = (path: string) => new URL(path, environment.api).toString();

/** Synthetic `episode/{podcast}/{id}` GET. */
const episode = {
  id: episodeId,
  title: 'Synthetic Episode Title',
  description: 'Synthetic description',
  posted: false,
  tweeted: false,
  ignored: false,
  removed: false,
  explicit: false,
  // The app's JsonDateInterceptor turns this into a Date; there is no interceptor here.
  release: new Date('2026-01-02T03:04:05Z'),
  duration: '00:30:00',
  subjects: [],
  guests: []
};

/**
 * Where the buttons live: Close sits next to Submit in the dialog actions, and the curator moves
 * (Move to film, Attach as trailer, Move to TV show) live on a Catalogue tab, like the podcast editor's.
 */
describe('EditEpisodeDialogComponent layout', () => {
  const originalMatchMedia = Object.getOwnPropertyDescriptor(window, 'matchMedia');
  let fixture: ComponentFixture<EditEpisodeDialogComponent>;
  let open: ReturnType<typeof vi.fn>;
  let close: ReturnType<typeof vi.fn>;
  let roles: BehaviorSubject<string[]>;

  beforeEach(async () => {
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: (q: string) => ({
        matches: false, media: q,
        addListener: () => { }, removeListener: () => { }, addEventListener: () => { }, removeEventListener: () => { }
      })
    });
    open = vi.fn(() => ({ afterClosed: () => new Subject<unknown>().asObservable() }));
    close = vi.fn();
    roles = new BehaviorSubject<string[]>([]);
    await TestBed.configureTestingModule({
      imports: [EditEpisodeDialogComponent],
      providers: [
        provideZonelessChangeDetection(),
        // Tab bodies switch on animation end, which jsdom never fires.
        { provide: MATERIAL_ANIMATIONS, useValue: { animationsDisabled: true } },
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: MAT_DIALOG_DATA, useValue: { podcastIdentifier: podcastId, episodeId } },
        { provide: MatDialogRef, useValue: { close } },
        {
          provide: AuthServiceWrapper,
          useValue: {
            authService: { getAccessTokenSilently: () => of('test-token') },
            roles
          }
        }
      ]
    })
      .overrideProvider(MatDialog, { useValue: { open } })
      .compileComponents();
  });

  afterEach(() => {
    TestBed.inject(HttpTestingController).verify();
    if (originalMatchMedia) {
      Object.defineProperty(window, 'matchMedia', originalMatchMedia);
    } else {
      delete (window as { matchMedia?: unknown }).matchMedia;
    }
  });

  async function expectSoon(url: string) {
    const http = TestBed.inject(HttpTestingController);
    for (let i = 0; i < 30; i++) {
      const hits = http.match((r) => r.urlWithParams === url && r.method === 'GET');
      if (hits.length === 1) {
        return hits[0];
      }
      await Promise.resolve();
    }
    return http.expectOne((r) => r.urlWithParams === url && r.method === 'GET');
  }

  async function settle() {
    for (let i = 0; i < 15; i++) {
      await Promise.resolve();
    }
    fixture.detectChanges();
    await fixture.whenStable();
  }

  async function loadAndFlush(overrides: Record<string, unknown> = {}) {
    fixture = TestBed.createComponent(EditEpisodeDialogComponent);
    fixture.detectChanges(); // runs ngOnInit
    (await expectSoon(api(`/episode/${podcastId}/${episodeId}`))).flush({ ...episode, ...overrides });
    (await expectSoon(api('/subjects'))).flush([{ name: 'Arts' }]);
    (await expectSoon(api('/people'))).flush([]);
    (await expectSoon(api('/languages'))).flush({ en: 'English' });
    (await expectSoon(api(`/podcast/${podcastId}`))).flush({ id: podcastId, name: 'Synthetic Podcast' });
    await settle();
    expect(el().querySelector('#error')).toBeNull();
    expect(el().querySelector('form#edit')).not.toBeNull();
  }

  const el = () => fixture.nativeElement as HTMLElement;
  const texts = (selector: string) =>
    Array.from(el().querySelectorAll(selector)).map((e) => (e.textContent ?? '').trim());

  /** Clicks a tab header and waits for its lazy body to render. */
  async function openTab(label: string) {
    fixture.detectChanges();
    const tab = Array.from(el().querySelectorAll<HTMLElement>('[role="tab"]'))
      .find((t) => (t.textContent ?? '').trim() === label);
    expect(tab).toBeTruthy();
    tab!.click();
    for (let i = 0; i < 5; i++) {
      fixture.detectChanges();
      await fixture.whenStable();
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    fixture.detectChanges();
  }

  /** Clicks the Catalogue tab header and waits for its lazy body to render. */
  async function openCatalogueTab() {
    await openTab('Catalogue');
  }

  it('clears an extra-row image to empty text when Remove image is clicked', async () => {
    await loadAndFlush();
    addAdditionalUrlControl(fixture.componentInstance.form()!);
    const image = fixture.componentInstance.form()!.controls.additionalUrls.at(0)!.controls.image;
    image.setValue('https://cdn.example.test/art.jpg');
    await openTab('Images');
    const button = el().querySelector<HTMLButtonElement>('button[aria-label="Remove image"]');
    expect(button).toBeTruthy();
    expect(button!.disabled).toBe(false);
    button!.click();
    fixture.detectChanges();
    expect(image.value).toBe('');
    expect(image.dirty).toBe(true);
  });

  it('puts Close next to Submit and nothing else in the dialog actions', async () => {
    await loadAndFlush();
    expect(texts('mat-dialog-actions button')).toEqual(['Close', 'Submit']);
  });

  it('adds a Catalogue tab after Guests holding Move to film, Attach as trailer, Attach as TV trailer/clip, Move to TV show and Merge duplicates', async () => {
    await loadAndFlush();
    expect(texts('[role="tab"]')).toEqual(['Details', 'Flags', 'Urls', 'Meta', 'Images', 'Also on YouTube', 'Guests', 'Catalogue']);
    await openCatalogueTab();
    expect(texts('.catalogue-actions button')).toEqual([
      'Move to film',
      'Attach as trailer',
      'Attach as TV trailer/clip',
      'Move to TV show',
      'Merge duplicates'
    ]);
  });

  it('adds Move to podcast on the Catalogue tab for Admin only and opens its dialog (RPP #1670)', async () => {
    roles.next(['Admin']);
    await loadAndFlush();
    await openCatalogueTab();
    expect(texts('.catalogue-actions button')).toEqual([
      'Move to film',
      'Move to podcast',
      'Attach as trailer',
      'Attach as TV trailer/clip',
      'Move to TV show',
      'Merge duplicates'
    ]);
    el().querySelector<HTMLButtonElement>('.catalogue-actions .move-to-podcast')!.click();
    expect(open).toHaveBeenCalledWith(
      MoveEpisodeToPodcastDialogComponent,
      expect.objectContaining({ disableClose: true })
    );
  });

  it('describes each Catalogue action by its hint', async () => {
    await loadAndFlush();
    await openCatalogueTab();
    const buttons = Array.from(el().querySelectorAll<HTMLButtonElement>('.catalogue-actions button'));
    expect(buttons).toHaveLength(5);
    for (const button of buttons) {
      const id = button.getAttribute('aria-describedby');
      expect(id).toBeTruthy();
      const hint = el().querySelector(`#${id}`);
      expect(hint?.classList.contains('catalogue-hint')).toBe(true);
      const text = hint?.textContent?.trim() ?? '';
      if (button.classList.contains('merge-duplicates')) {
        expect(text).toMatch(/^Merges other episodes in this podcast into this one/);
      } else if (button.classList.contains('move-to-podcast')) {
        expect(text).toMatch(/^Moves this episode into another podcast/);
      } else {
        expect(text).toMatch(/^Takes this episode out of the podcast and /);
      }
    }
    expect(texts('.catalogue-confirm-note')).toEqual(['Each one asks you to confirm first.']);
  });

  it.each([
    ['.move-to-film', MoveEpisodeToFilmDialogComponent],
    ['.attach-trailer', AttachTrailerDialogComponent],
    ['.attach-tv-show-trailer', AttachTvShowTrailerDialogComponent],
    ['.move-to-tv-show', MoveEpisodeToTvShowDialogComponent],
    ['.merge-duplicates', MergeDuplicateEpisodesDialogComponent]
  ] as const)('%s on the Catalogue tab opens its confirming dialog and does not submit or close', async (selector, dialog) => {
    await loadAndFlush();
    await openCatalogueTab();
    el().querySelector<HTMLButtonElement>(`.catalogue-actions ${selector}`)!.click();
    expect(open).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledWith(dialog, expect.objectContaining({ disableClose: true }));
    expect(close).not.toHaveBeenCalled();
  });

  it('Approve / Reject on a held split-off reach setApprovalDecision, flow back to the form, and go out on Submit', async () => {
    await loadAndFlush({ approvalStatus: ApprovalStatusDto.AwaitingApproval, removed: true, podcastId });
    const send = vi.spyOn(fixture.componentInstance, 'send').mockImplementation(() => undefined);
    await openTab('Flags');
    const approve = el().querySelector<HTMLButtonElement>('.approve-split-off');
    const reject = el().querySelector<HTMLButtonElement>('.reject-split-off');
    expect(approve).toBeTruthy();
    expect(approve!.getAttribute('aria-pressed')).toBe('false');

    approve!.click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(fixture.componentInstance.approvalDecision()).toBe('Approve');
    expect(approve!.getAttribute('aria-pressed')).toBe('true');
    expect(approve!.querySelector('mat-icon')?.textContent?.trim()).toBe('check');
    expect(reject!.getAttribute('aria-pressed')).toBe('false');

    reject!.click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(fixture.componentInstance.approvalDecision()).toBe('Reject');
    expect(reject!.getAttribute('aria-pressed')).toBe('true');
    expect(reject!.querySelector('mat-icon')?.textContent?.trim()).toBe('check');
    expect(approve!.getAttribute('aria-pressed')).toBe('false');

    el().querySelector<HTMLButtonElement>('mat-dialog-actions button:last-child')!.click();
    expect(send).toHaveBeenCalledWith(podcastId, episodeId, { approvalDecision: 'Reject' });
  });

  it('reloadPeople returns an empty list on 404 and rejects on a 500', async () => {
    await loadAndFlush();
    const reload = (fixture.componentInstance as unknown as { reloadPeople: () => Promise<Person[] | undefined> }).reloadPeople;
    const peopleUrl = api('/people');

    const missing = reload();
    (await expectSoon(peopleUrl)).flush(null, { status: 404, statusText: 'Not Found' });
    await expect(missing).resolves.toEqual([]);

    const failed = reload();
    (await expectSoon(peopleUrl)).flush(null, { status: 500, statusText: 'Error' });
    await expect(failed).rejects.toBeTruthy();
  });

  it('shows no Catalogue tab when parent-entity curation is off', async () => {
    const flags = environment.catalogueParentCuration;
    environment.catalogueParentCuration = { ...flags, edit: false };
    try {
      await loadAndFlush();
      expect(texts('[role="tab"]')).not.toContain('Catalogue');
      expect(texts('mat-dialog-actions button')).toEqual(['Close', 'Submit']);
    } finally {
      environment.catalogueParentCuration = flags;
    }
  });
});
