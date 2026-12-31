import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection, PLATFORM_ID, signal } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { provideRouter, Router } from '@angular/router';
import { of, Subject } from 'rxjs';
import { AuthServiceWrapper } from '../auth-service-wrapper.class';
import { DiscoveryBanService } from '../discovery-ban.service';
import { DiscoveryCurationSessionService } from '../discovery-curation-session.service';
import { DiscoveryResult } from '../discovery-result.interface';
import { SiteService } from '../site.service';
import { DiscoverySubmissionsService } from '../discovery-supervision/discovery-submissions.service';
import { StagedSubmissionLauncher } from '../staged-submission-launcher.service';
import { SubmitDiscoveryState } from '../submit-discovery-state.interface';
import { DiscoveryApiComponent } from './discovery-api.component';
import { SuggestionDraftStore } from '../discovery-suggestion-drafts/suggestion-draft.store';

/** Discovery outcomes that are Staged (RPP #1686 / S9) link to Resume (website #757). */
describe('DiscoveryApiComponent staged outcomes', () => {
  const idA = 'a1111111-0000-4000-8000-000000000001';
  const idB = 'a1111111-0000-4000-8000-000000000002';
  let snackOpen: ReturnType<typeof vi.fn>;
  let action: Subject<void>;
  let dialogOpen: ReturnType<typeof vi.fn>;
  let launcherOpen: ReturnType<typeof vi.fn>;

  const card = (id: string): DiscoveryResult => ({
    id,
    urls: { spotify: undefined, apple: undefined, youtube: undefined },
    episodeName: 'Synthetic episode',
    showName: 'Synthetic show',
    episodeDescription: 'desc',
    showDescription: undefined,
    released: new Date('2026-10-01T10:00:00Z'),
    duration: undefined,
    subjects: [],
    youTubeViews: undefined,
    youTubeChannelMembers: undefined,
    containsSyntheticMedia: undefined,
    guests: undefined,
    imageUrl: undefined,
    enrichedTimeFromApple: false,
    enrichedUrlFromSpotify: false,
    matchingPodcasts: null,
    acceptProbability: 0.9,
    autoHidden: false,
    isFocused: undefined,
    youTubeChannelId: undefined
  });

  beforeEach(async () => {
    action = new Subject<void>();
    snackOpen = vi.fn().mockReturnValue({ onAction: () => action.asObservable() });
    dialogOpen = vi.fn();
    launcherOpen = vi.fn().mockResolvedValue(undefined);
    await TestBed.configureTestingModule({
      imports: [DiscoveryApiComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: PLATFORM_ID, useValue: 'server' },
        { provide: AuthServiceWrapper, useValue: { roles: of([]), authService: { getAccessTokenSilently: () => of('token') } } },
        { provide: MatDialog, useValue: { open: dialogOpen } },
        { provide: MatSnackBar, useValue: { open: snackOpen } },
        { provide: SiteService, useValue: { setQuery: () => undefined, setPodcast: () => undefined, setSubject: () => undefined } },
        { provide: DiscoverySubmissionsService, useValue: {} },
        { provide: DiscoveryBanService, useValue: { ban: vi.fn() } },
        { provide: StagedSubmissionLauncher, useValue: { open: launcherOpen } },
        {
          provide: DiscoveryCurationSessionService,
          useValue: {
            snapshot: signal(null),
            connected: signal(false),
            refreshError: signal(false),
            connect: vi.fn().mockResolvedValue(undefined),
            disconnect: vi.fn(),
            syncDocuments: vi.fn().mockResolvedValue(true),
            includePending: vi.fn().mockResolvedValue(true),
            setVote: vi.fn().mockResolvedValue(undefined),
            clearVotes: vi.fn().mockResolvedValue(undefined)
          }
        }
      ]
    }).compileComponents();
  });

  async function saveClosingWith(state: Partial<SubmitDiscoveryState>) {
    const component = TestBed.createComponent(DiscoveryApiComponent).componentInstance;
    const afterClosed = new Subject<SubmitDiscoveryState | undefined>();
    dialogOpen.mockReturnValue({ componentInstance: { submit: vi.fn().mockResolvedValue(undefined) }, afterClosed: () => afterClosed.asObservable() });
    component.results.set([card(idA), card(idB)]);
    component.documentIds.set(['doc-1']);
    component.selectedIds.set([idA, idB]);
    component.displaySave.set(true);
    const saving = component.save();
    await Promise.resolve();
    afterClosed.next({ hasErrors: false, erroredItems: [], allErrored: false, endpointError: false, ...state });
    afterClosed.complete();
    await saving;
    await Promise.resolve();
    return component;
  }

  it('one staged item says so and the snackbar action Resume opens the Add dialog on it', async () => {
    await saveClosingWith({ stagedSubmissionIds: ['s1'], episodeIds: [] });
    expect(snackOpen.mock.calls[0][0]).toBe('Discovery sent. 1 item is staged for review.');
    expect(snackOpen.mock.calls[0][1]).toBe('Resume');
    action.next();
    expect(launcherOpen).toHaveBeenCalledWith('s1');
  });

  it('several staged items link to the Pending page', async () => {
    const router = TestBed.inject(Router);
    const navigate = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    await saveClosingWith({ stagedSubmissionIds: ['s1', 's2'], episodeIds: [] });
    expect(snackOpen.mock.calls[0][0]).toBe('Discovery sent. 2 items are staged for review.');
    expect(snackOpen.mock.calls[0][1]).toBe('Pending');
    action.next();
    expect(navigate).toHaveBeenCalledWith(['/pending']);
    expect(launcherOpen).not.toHaveBeenCalled();
  });

  it('when some results were ingested too, Review of the ingested episodes stays the action and the staged count is added', async () => {
    await saveClosingWith({ stagedSubmissionIds: ['s1'], episodeIds: ['pod/ep'] });
    expect(snackOpen.mock.calls[0][0]).toBe('Discovery Sent! 1 staged for review.');
    expect(snackOpen.mock.calls[0][1]).toBe('Review');
  });

  it('with the server flag off nothing is staged and the snackbar is the one it always was', async () => {
    await saveClosingWith({ stagedSubmissionIds: [], episodeIds: ['pod/ep'] });
    expect(snackOpen.mock.calls[0][0]).toBe('Discovery Sent!');
    expect(snackOpen.mock.calls[0][1]).toBe('Review');
    await saveClosingWith({ episodeIds: [] });
    expect(snackOpen.mock.calls[1][1]).toBe('Ok');
  });
});

/** Website #822: drafts go with Save for a supervised curator only, and survive a refused Save. */
describe('DiscoveryApiComponent subject suggestions', () => {
  const id = 'a1111111-0000-4000-8000-000000000001';
  const draft = { resultId: id, subject: 'Flat Earth', reason: 'why', matchedTerms: [] as string[] };

  async function setup(roles: string[]) {
    TestBed.resetTestingModule();
    const afterClosed = new Subject<SubmitDiscoveryState | undefined>();
    const submit = vi.fn().mockResolvedValue(undefined);
    const dialogOpen = vi.fn().mockReturnValue({ componentInstance: { submit }, afterClosed: () => afterClosed.asObservable() });
    await TestBed.configureTestingModule({
      imports: [DiscoveryApiComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: PLATFORM_ID, useValue: 'server' },
        { provide: AuthServiceWrapper, useValue: { roles: of(roles), authService: { getAccessTokenSilently: () => of('token') } } },
        { provide: MatDialog, useValue: { open: dialogOpen } },
        { provide: MatSnackBar, useValue: { open: vi.fn().mockReturnValue({ onAction: () => of() }) } },
        { provide: SiteService, useValue: { setQuery: () => undefined, setPodcast: () => undefined, setSubject: () => undefined } },
        { provide: DiscoverySubmissionsService, useValue: {} },
        { provide: DiscoveryBanService, useValue: { ban: vi.fn() } },
        { provide: StagedSubmissionLauncher, useValue: { open: vi.fn() } },
        {
          provide: DiscoveryCurationSessionService,
          useValue: { snapshot: signal(null), disconnect: vi.fn(), clearVotes: vi.fn().mockResolvedValue(undefined), syncDocuments: vi.fn(), setVote: vi.fn().mockResolvedValue(undefined) }
        }
      ]
    }).compileComponents();
    const fixture = TestBed.createComponent(DiscoveryApiComponent);
    const component = fixture.componentInstance;
    const store = fixture.debugElement.injector.get(SuggestionDraftStore);
    store.type(id, 'subject', draft.subject);
    store.type(id, 'reason', draft.reason);
    store.add(id);
    component.results.set([{ id, acceptProbability: 0.9, autoHidden: false } as DiscoveryResult]);
    component.documentIds.set(['doc-1']);
    component.selectedIds.set([id]);
    const close = async (state: Partial<SubmitDiscoveryState>) => {
      const saving = component.save();
      await Promise.resolve();
      afterClosed.next({ hasErrors: false, erroredItems: [], allErrored: false, endpointError: false, ...state });
      await saving;
    };
    return { component, store, submit, close };
  }

  it('a supervised curator\'s Save carries the drafts, and a held submit clears them', async () => {
    const { store, submit, close } = await setup(['SupervisedCurator']);
    await close({ heldSubmissionId: 's1' });
    expect(submit).toHaveBeenCalledWith({ documentIds: ['doc-1'], resultIds: [id], subjectSuggestions: [draft] });
    expect(store.payload([id])).toEqual([]);
  });

  it('a refused Save keeps the drafts', async () => {
    const { store, close } = await setup(['SupervisedCurator']);
    await close({ endpointError: true, errorMessage: 'too long' });
    expect(store.payload([id])).toEqual([draft]);
  });

  it('a picked film selects the card and goes with Save; unselecting the card or Undo drops it', async () => {
    const { component, submit, close } = await setup(['Curator']);
    component.selectedIds.set([]);
    const film = { id: 'film-1', name: 'Manic', description: '', subjects: [], match: 'strong' };

    component.chooseFilm(id, film);
    TestBed.tick();
    expect(component.selectedIds()).toEqual([id]);
    expect(component.filmChoices()[id]?.name).toBe('Manic');

    component.undoFilm(id);
    TestBed.tick();
    expect(component.selectedIds()).toEqual([]);
    expect(component.filmChoices()).toEqual({});

    component.chooseFilm(id, film);
    component.handleEvent({ id: id, selected: false });
    TestBed.tick();
    expect(component.filmChoices()).toEqual({});

    component.handleEvent({ id: id, selected: true });
    component.chooseFilm(id, film);
    component.undoFilm(id);
    TestBed.tick();
    expect(component.selectedIds()).toEqual([id]);

    component.chooseFilm(id, film);
    await close({ heldSubmissionId: 's1' });
    expect(submit).toHaveBeenCalledWith({ documentIds: ['doc-1'], resultIds: [id], filmIds: { [id]: 'film-1' } });
  });

  it('"Keep as podcast" selects the card and goes with Save; unselecting the card or Undo drops it (website#941)', async () => {
    const { component, submit, close } = await setup(['Curator']);
    component.selectedIds.set([]);

    component.keepAsPodcast(id);
    TestBed.tick();
    expect(component.selectedIds()).toEqual([id]);
    expect(component.filmChoices()[id]).toEqual({ keepAsPodcast: true, wasSelected: false });

    component.undoFilm(id);
    TestBed.tick();
    expect(component.selectedIds()).toEqual([]);
    expect(component.filmChoices()).toEqual({});

    component.keepAsPodcast(id);
    component.handleEvent({ id: id, selected: false });
    TestBed.tick();
    expect(component.filmChoices()).toEqual({});

    component.keepAsPodcast(id);
    await close({ heldSubmissionId: 's1' });
    expect(submit).toHaveBeenCalledWith({ documentIds: ['doc-1'], resultIds: [id], keptIds: [id] });
  });

  it('a full curator never sends suggestions', async () => {
    const { submit, close } = await setup(['Curator']);
    await close({});
    expect(submit).toHaveBeenCalledWith({ documentIds: ['doc-1'], resultIds: [id] });
  });
});
