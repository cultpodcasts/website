import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection, PLATFORM_ID, signal, WritableSignal } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { environment } from '../../environments/environment';
import { AuthServiceWrapper } from '../auth-service-wrapper.class';
import { DiscoveryBanService } from '../discovery-ban.service';
import { DiscoveryCurationSessionSnapshot } from '../discovery-curation-session.interface';
import { DiscoveryCurationSessionService } from '../discovery-curation-session.service';
import { DiscoveryResult } from '../discovery-result.interface';
import { SiteService } from '../site.service';
import { DiscoverySubmissionsService } from '../discovery-supervision/discovery-submissions.service';
import { DiscoveryApiComponent } from './discovery-api.component';

describe('DiscoveryApiComponent channel ban', () => {
  const visibleId = 'b6f1c2d4-0000-4000-8000-000000000001';
  const hiddenId = 'b6f1c2d4-0000-4000-8000-000000000002';
  const otherId = 'b6f1c2d4-0000-4000-8000-000000000003';
  const channelId = 'UCbannedchannel000000001';

  function card(overrides: Partial<DiscoveryResult> = {}): DiscoveryResult {
    return {
      id: visibleId,
      urls: { spotify: undefined, apple: undefined, youtube: undefined },
      episodeName: 'Evening briefing',
      showName: 'Northwind Briefing',
      episodeDescription: 'A synthetic episode',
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
      acceptProbability: null,
      autoHidden: false,
      isFocused: undefined,
      youTubeChannelId: channelId,
      ...overrides
    };
  }

  it('hides a same-channel auto-hidden card loaded after the ban and leaves it out of Save', async () => {
    const visible = card();
    const hidden = card({ id: hiddenId, episodeName: 'Morning briefing', autoHidden: true });
    const sameNameOtherChannel = card({
      id: otherId,
      episodeName: 'Harbour edition',
      autoHidden: true,
      youTubeChannelId: 'UCotherchannel0000000001'
    });
    const ban = vi.fn().mockResolvedValue({
      podcast: {
        id: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
        name: 'Northwind Briefing',
        removed: true,
        youTubeChannelId: channelId
      },
      discovery: { ids: ['doc-1'], hiddenCount: 0, results: [visible] }
    });
    const submit = vi.fn().mockResolvedValue(undefined);

    await TestBed.configureTestingModule({
      imports: [DiscoveryApiComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: PLATFORM_ID, useValue: 'server' },
        {
          provide: AuthServiceWrapper,
          useValue: { roles: of([]), authService: { getAccessTokenSilently: () => of('token') } }
        },
        { provide: MatDialog, useValue: { open: vi.fn() } },
        { provide: MatSnackBar, useValue: { open: vi.fn() } },
        { provide: SiteService, useValue: { setQuery: () => undefined, setPodcast: () => undefined, setSubject: () => undefined } },
        { provide: DiscoverySubmissionsService, useValue: {} },
        { provide: DiscoveryBanService, useValue: { ban } }
      ]
    }).compileComponents();

    const fixture = TestBed.createComponent(DiscoveryApiComponent);
    const component = fixture.componentInstance;
    const http = TestBed.inject(HttpTestingController);
    vi.mocked(TestBed.inject(MatDialog).open).mockReturnValue({
      componentInstance: { submit },
      afterClosed: () => of(undefined)
    } as never);

    component.results.set([visible]);
    component.selectedIds.set([visibleId, hiddenId]);
    await component.removePodcast(visible);

    expect(component.hiddenResults().map(item => item.id)).not.toContain(hiddenId);
    expect(component.selectedIds()).not.toContain(visibleId);
    expect(component.selectedIds()).toContain(hiddenId);

    component.loadResults(true);
    await Promise.resolve();
    await Promise.resolve();
    const hiddenUrl = new URL('/discovery-curation', environment.api);
    hiddenUrl.searchParams.set('includeHidden', 'true');
    http.expectOne(hiddenUrl.toString()).flush({
      ids: ['doc-1'],
      hiddenCount: 2,
      results: [visible, hidden, sameNameOtherChannel]
    });

    expect(component.hiddenResults().map(item => item.id)).toEqual([otherId]);
    expect(component.visibleResults().map(item => item.id)).not.toContain(visibleId);
    expect(component.selectedIds()).not.toContain(hiddenId);

    await component.save();
    expect(submit).toHaveBeenCalledWith({
      documentIds: ['doc-1'],
      resultIds: []
    });
    http.verify();
  });

  describe('in place', () => {
    const podcast = { id: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee', name: 'Northwind Briefing', removed: true };
    const removedCard = card();
    const sameChannel = card({ id: hiddenId, episodeName: 'Morning briefing' });
    const other = card({
      id: otherId, showName: 'Harbour Hour', episodeName: 'Harbour edition', youTubeChannelId: 'UCotherchannel0000000001'
    });
    /** The re-read production gets: the removed channel's cards are still listed, their podcast no longer visible. */
    const stillListed = [removedCard, sameChannel].map(item => ({
      ...item,
      matchingPodcasts: [{ id: podcast.id, name: podcast.name, visible: false, visibleEpisodes: 0 }]
    }));
    let snapshot: WritableSignal<DiscoveryCurationSessionSnapshot | null>;
    let ban: ReturnType<typeof vi.fn>;
    let snack: ReturnType<typeof vi.fn>;

    async function render() {
      ban = vi.fn();
      snack = vi.fn();
      snapshot = signal(null);
      await TestBed.configureTestingModule({
        imports: [DiscoveryApiComponent],
        providers: [
          provideZonelessChangeDetection(),
          provideRouter([]),
          provideHttpClient(),
          provideHttpClientTesting(),
          { provide: PLATFORM_ID, useValue: 'server' },
          {
            provide: AuthServiceWrapper,
            useValue: { roles: of(['Curator']), authService: { getAccessTokenSilently: () => of('token') } }
          },
          {
            provide: DiscoveryCurationSessionService,
            useValue: { snapshot, disconnect: vi.fn(), setVote: vi.fn().mockResolvedValue(undefined) }
          },
          { provide: MatDialog, useValue: { open: vi.fn() } },
          { provide: MatSnackBar, useValue: { open: snack } },
          { provide: SiteService, useValue: { setQuery: () => undefined, setPodcast: () => undefined, setSubject: () => undefined } },
          { provide: DiscoverySubmissionsService, useValue: {} },
          { provide: DiscoveryBanService, useValue: { ban } }
        ]
      }).compileComponents();
      const fixture = TestBed.createComponent(DiscoveryApiComponent);
      const component = fixture.componentInstance;
      component.results.set([removedCard, other, sameChannel]);
      component.selectedIds.set([visibleId, otherId]);
      component.isLoading.set(false);
      await fixture.whenStable();
      const el = fixture.nativeElement as HTMLElement;
      const cardOf = (id: string) => el.querySelector<HTMLElement>(`mat-card[data-id="${id}"]`)!;
      return { fixture, component, cardOf };
    }

    it.each([
      ['still listed', [...stillListed, other]],
      ['no longer listed', [other]]
    ])('fades the removed channel\'s cards where they are, %s by the server, without rebuilding the list', async (_, results) => {
      const { fixture, component, cardOf } = await render();
      const before = [visibleId, otherId, hiddenId].map(cardOf);
      let answer!: (value: unknown) => void;
      ban.mockReturnValue(new Promise(resolve => answer = resolve));

      const removing = component.removePodcast(removedCard);
      await fixture.whenStable();

      // Loading state is what used to take the grid away and lose the scroll position.
      expect(component.isLoading()).toBe(false);
      expect(cardOf(visibleId)).toBe(before[0]);
      expect(cardOf(visibleId).classList).not.toContain('removed');

      answer({ podcast, discovery: { ids: ['doc-1'], hiddenCount: 0, results } });
      await removing;
      await fixture.whenStable();

      expect([...(fixture.nativeElement as HTMLElement).querySelectorAll('mat-card.result')]).toEqual(before);
      expect(cardOf(visibleId).classList).toContain('removed');
      expect(cardOf(hiddenId).classList).toContain('removed');
      expect(cardOf(visibleId).hasAttribute('inert')).toBe(true);
      expect(cardOf(otherId).classList).not.toContain('removed');
      expect(component.selectedIds()).toEqual([otherId]);
      expect(component.visibleResults().map(x => x.id)).toEqual([otherId]);

      cardOf(visibleId).click();
      expect(component.selectedIds()).toEqual([otherId]);
    });

    it('cannot select a removed card through its footer, which asks nothing', async () => {
      const { fixture, component, cardOf } = await render();
      component.displaySave.set(true);
      await fixture.whenStable();
      const footerOf = (id: string) => cardOf(id).parentElement!.querySelector('[card-footer]');
      expect(footerOf(visibleId)).not.toBeNull();
      ban.mockResolvedValue({ podcast, discovery: { ids: ['doc-1'], hiddenCount: 0, results: [...stillListed, other] } });

      await component.removePodcast(removedCard);
      await fixture.whenStable();

      expect(footerOf(visibleId)).toBeNull();
      expect(footerOf(otherId)).not.toBeNull();
    });

    it('does not tick a removed card again from its vote in the shared session', async () => {
      const { fixture, component } = await render();
      ban.mockResolvedValue({ podcast, discovery: { ids: ['doc-1'], hiddenCount: 0, results: [...stillListed, other] } });
      await component.removePodcast(removedCard);

      snapshot.set({
        includedDocumentIds: ['doc-1'], pendingDocumentIds: [], selectedResultIds: [visibleId, otherId],
        votesByResultId: {}, presence: {}, rev: 5, updatedAt: new Date('2026-10-01T10:00:00Z')
      });
      await fixture.whenStable();

      expect(component.selectedIds()).toEqual([otherId]);
    });

    it('leaves the card as it was and says so when removal fails', async () => {
      const { fixture, component, cardOf } = await render();
      ban.mockRejectedValue(new Error('Remove was not acknowledged.'));

      await component.removePodcast(removedCard);
      await fixture.whenStable();

      expect(cardOf(visibleId).classList).not.toContain('removed');
      expect(cardOf(visibleId).classList).toContain('selected');
      expect(component.selectedIds()).toEqual([visibleId, otherId]);
      expect(snack).toHaveBeenCalledWith('Remove was not acknowledged.', 'Ok', expect.anything());
    });
  });
});
