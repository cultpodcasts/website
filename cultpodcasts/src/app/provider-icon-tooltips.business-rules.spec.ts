import { Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection, PLATFORM_ID } from '@angular/core';
import { provideRouter } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { EpisodeLinksComponent } from './episode-links/episode-links.component';
import { EpisodePodcastLinksComponent } from './episode-podcast-links/episode-podcast-links.component';
import { EpisodeImageComponent } from './episode-image/episode-image.component';
import { DiscoveryItemComponent } from './discovery-item/discovery-item.component';
import { EpisodePlayerComponent } from './episode-player/episode-player.component';
import { PlayerService } from './player.service';
import { SearchResult } from './search-result.interface';

const services = {
  youtube: { url: 'https://www.youtube.com/watch?v=abc1234' },
  amazonPrime: { url: 'https://www.primevideo.com/detail/abc' },
  itvx: { url: 'https://www.itv.com/watch/a/b' }
};

function hit(partial: Partial<SearchResult> = {}): SearchResult {
  return {
    id: 'id',
    podcastName: 'Show',
    episodeTitle: 'Title',
    episodeDescription: '',
    release: new Date('2024-01-01T00:00:00Z'),
    duration: '1:30:00',
    ...partial
  };
}

async function render<T>(component: Type<T>, inputs: Record<string, unknown>) {
  const fixture = TestBed.createComponent(component);
  for (const [name, value] of Object.entries(inputs)) {
    fixture.componentRef.setInput(name, value);
  }
  fixture.detectChanges();
  await fixture.whenStable();
  return fixture.nativeElement as HTMLElement;
}

function titles(element: HTMLElement, selector: string): (string | null)[] {
  return [...element.querySelectorAll(selector)].map((link) => link.getAttribute('title'));
}

describe('Provider and identity icon links name their service in a tooltip (website#923)', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([]),
        provideHttpClient(),
        { provide: PLATFORM_ID, useValue: 'server' },
        { provide: MatDialog, useValue: { open: vi.fn() } },
        { provide: MatSnackBar, useValue: { open: vi.fn() } }
      ]
    }).compileComponents();
  });

  it('titles every watch and identity icon on a film', async () => {
    const element = await render(EpisodeLinksComponent, {
      episode: hit({ contentKind: 'Film', services, imdbId: 'tt11280740', tmdbId: 123 })
    });
    expect(titles(element, 'a')).toEqual(['YouTube', 'Amazon Prime Video', 'ITVX', 'IMDb', 'TMDB']);
  });

  it('names TheTVDB links, including the series fallback, on a TV episode', async () => {
    const element = await render(EpisodeLinksComponent, {
      episode: hit({ contentKind: 'TvShowEpisode', seriesTvdbId: 1001 })
    });
    expect(titles(element, 'a')).toEqual(['TVDB (series)']);
  });

  it('titles the listen icons on a curator card', async () => {
    const element = await render(EpisodePodcastLinksComponent, {
      episode: { urls: { spotify: 'https://open.spotify.com/episode/abc' }, services }
    });
    expect(titles(element, 'a')).toContain('Spotify');
    expect(titles(element, 'a')).toContain('Amazon Prime Video');
    expect(titles(element, 'a').every((title) => !!title)).toBe(true);
  });

  it('titles the icons in the episode image links overlay', async () => {
    const element = await render(EpisodeImageComponent, {
      searchResult: hit({ services, image: new URL('https://example.com/a.jpg') })
    });
    expect(titles(element, 'a[mat-icon-button]')).toEqual(['YouTube', 'Amazon Prime Video', 'ITVX']);
  });

  it('titles the listen icons on a discovery item', async () => {
    const element = await render(DiscoveryItemComponent, {
      result: {
        id: 'b6f1c2d4-0000-4000-8000-000000000001',
        urls: {
          spotify: new URL('https://open.spotify.com/episode/abc'),
          apple: new URL('https://podcasts.apple.com/gb/podcast/a/id1?i=2'),
          youtube: new URL('https://www.youtube.com/watch?v=abc1234')
        },
        episodeName: 'Episode',
        showName: 'Show',
        episodeDescription: 'Description',
        released: new Date('2026-10-01T10:00:00Z'),
        subjects: [],
        matchingPodcasts: null,
        acceptProbability: null,
        autoHidden: false
      }
    });
    expect(titles(element, '.discovery-service-links a')).toEqual(['YouTube', 'Spotify', 'Apple Podcasts']);
  });

  it('titles the player link that opens the episode on the service', async () => {
    TestBed.inject(PlayerService).play(hit({ youtubeId: 'abc123' }), { mode: 'dock' });
    const element = await render(EpisodePlayerComponent, {});
    expect(titles(element, 'a.stage__external')).toEqual(['Open in YouTube']);
  });
});
