import { NO_ERRORS_SCHEMA, PLATFORM_ID, provideZonelessChangeDetection, Type } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, provideRouter } from '@angular/router';
import { MatDialog } from '@angular/material/dialog';
import { MatMenuModule } from '@angular/material/menu';
import { MatSnackBar } from '@angular/material/snack-bar';
import { of } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthServiceWrapper } from '../auth-service-wrapper.class';
import { HeroCurationService } from '../hero-curation.service';
import { HeroPromoteButtonComponent } from '../hero-promote-button/hero-promote-button.component';
import { ODataService } from '../odata.service';
import { PlayableDetailEpisodeComponent } from '../playable-detail-episode/playable-detail-episode.component';
import { PlayableDetailFilmComponent } from '../playable-detail-film/playable-detail-film.component';
import { PlayableDetailNewsComponent } from '../playable-detail-news/playable-detail-news.component';
import { PlayableDetailTvComponent } from '../playable-detail-tv/playable-detail-tv.component';
import { PlayerService } from '../player.service';
import { SearchDescriptionPipe } from '../search-description.pipe';
import { SearchResult } from '../search-result.interface';
import { SiteService } from '../site.service';
import { PlayableDetailShellComponent } from './playable-detail-shell.component';

const NOW = new Date('2026-12-20T12:00:00Z');
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

interface Kind {
  name: string;
  component: Type<unknown>;
  input: string;
  contentKind: SearchResult['contentKind'];
}

const promotableKinds: Kind[] = [
  { name: 'TV episode', component: PlayableDetailTvComponent, input: 'tvShowEpisode', contentKind: 'TvShowEpisode' },
  { name: 'film', component: PlayableDetailFilmComponent, input: 'film', contentKind: 'Film' },
  { name: 'news report', component: PlayableDetailNewsComponent, input: 'newsReport', contentKind: 'NewsReport' }
];

function playable(kind: Kind, offsetMs = -60_000): SearchResult {
  return {
    id: 'item-1',
    episodeTitle: 'Invented title',
    episodeDescription: 'Invented description.',
    podcastName: 'Invented parent',
    duration: '00:30:00',
    release: new Date(NOW.getTime() + offsetMs),
    subjects: [],
    contentKind: kind.contentKind
  };
}

const curation = (episodeIds: string[]) => ({ episodeIds, railSubjects: [], updatedAt: null });

let heroCuration: { getHeroCuration: ReturnType<typeof vi.fn>; toggleEpisode: ReturnType<typeof vi.fn> };

async function render(kind: Kind, result: SearchResult, roles: string[] = ['Curator']): Promise<ComponentFixture<unknown>> {
  TestBed.resetTestingModule();
  await TestBed.configureTestingModule({
    imports: [kind.component],
    providers: [
      provideZonelessChangeDetection(),
      provideRouter([]),
      { provide: PLATFORM_ID, useValue: 'server' },
      { provide: ActivatedRoute, useValue: { params: of({}), queryParams: of({}) } },
      { provide: AuthServiceWrapper, useValue: { roles: of(roles) } },
      { provide: HeroCurationService, useValue: heroCuration },
      { provide: MatSnackBar, useValue: { open: () => undefined } },
      { provide: MatDialog, useValue: { open: () => undefined } },
      { provide: SiteService, useValue: { setQuery() {}, setPodcast() {}, setSubject() {} } },
      { provide: ODataService, useValue: { getEntities: () => of({ entities: [] }) } },
      { provide: PlayerService, useValue: { episode: () => undefined, mode: () => 'dock', play: () => undefined } }
    ]
  })
    .overrideComponent(PlayableDetailShellComponent, {
      set: { imports: [MatMenuModule, SearchDescriptionPipe, HeroPromoteButtonComponent], schemas: [NO_ERRORS_SCHEMA] }
    })
    .compileComponents();

  const fixture = TestBed.createComponent(kind.component);
  fixture.componentRef.setInput(kind.input, result);
  await settle(fixture);
  return fixture;
}

async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
  fixture.detectChanges();
  await fixture.whenStable();
  // Let the curation promise resolve, then render what it set.
  await Promise.resolve();
  fixture.detectChanges();
}

function star(fixture: ComponentFixture<unknown>): HTMLButtonElement | null {
  return (fixture.nativeElement as HTMLElement).querySelector('.episode-toolbar app-hero-promote-button button');
}

describe('Playable detail pages: hero promote control (website#766)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    heroCuration = {
      getHeroCuration: vi.fn().mockResolvedValue(curation([])),
      toggleEpisode: vi.fn().mockResolvedValue(curation(['item-1']))
    };
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe.each(promotableKinds)('$name page', (kind) => {
    it('lets a curator promote a release from the past week, then shows it as promoted', async () => {
      const fixture = await render(kind, playable(kind));
      expect(star(fixture)?.getAttribute('aria-label')).toBe('Promote to hero');

      star(fixture)!.click();
      await settle(fixture);

      expect(heroCuration.toggleEpisode).toHaveBeenCalledWith('item-1', [], null);
      expect(star(fixture)?.getAttribute('aria-label')).toBe('Remove from hero');
    });

    it('puts the star back when saving fails', async () => {
      heroCuration.toggleEpisode.mockRejectedValue(new Error('offline'));
      const fixture = await render(kind, playable(kind));

      star(fixture)!.click();
      await settle(fixture);

      expect(star(fixture)?.getAttribute('aria-label')).toBe('Promote to hero');
    });

    it.each([
      { when: 'released exactly now', offsetMs: 0, shown: true },
      { when: 'released exactly seven days ago', offsetMs: -WEEK_MS, shown: true },
      { when: 'released just over seven days ago', offsetMs: -WEEK_MS - 1, shown: false },
      { when: 'not released yet', offsetMs: 1, shown: false }
    ])('$when: control shown is $shown', async ({ offsetMs, shown }) => {
      const fixture = await render(kind, playable(kind, offsetMs));

      expect(star(fixture) !== null).toBe(shown);
    });

    it('keeps the control on an already promoted item outside the week, so it can be removed', async () => {
      heroCuration.getHeroCuration.mockResolvedValue(curation(['item-1']));

      const fixture = await render(kind, playable(kind, -2 * WEEK_MS));

      expect(star(fixture)?.getAttribute('aria-label')).toBe('Remove from hero');
    });

    it('shows nothing and reads no curation for a visitor who is not a curator', async () => {
      const fixture = await render(kind, playable(kind), []);

      expect(star(fixture)).toBeNull();
      expect(heroCuration.getHeroCuration).not.toHaveBeenCalled();
    });
  });

  it('adds no control to the podcast episode page', async () => {
    const kind: Kind = {
      name: 'podcast episode', component: PlayableDetailEpisodeComponent, input: 'episode', contentKind: 'Episode'
    };

    const fixture = await render(kind, playable(kind));

    expect(star(fixture)).toBeNull();
    expect(heroCuration.getHeroCuration).not.toHaveBeenCalled();
  });
});
