import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { provideRouter } from '@angular/router';
import { OverlayContainer } from '@angular/cdk/overlay';
import { By } from '@angular/platform-browser';
import { MatTooltip } from '@angular/material/tooltip';
import { ApiEpisode } from '../api-episode.interface';
import { playableCuratorActionLabel } from '../content-kind-label';
import { CuratorPlayableCardComponent } from './curator-playable-card.component';

function row(contentKind?: string, overrides: Partial<ApiEpisode> = {}): ApiEpisode {
  return {
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    title: 'Synthetic title',
    displayTitle: 'Synthetic title',
    description: '',
    displayDescription: '',
    posted: false,
    tweeted: false,
    ignored: false,
    removed: false,
    explicit: false,
    release: new Date('2026-01-02T00:00:00Z'),
    duration: '0:06:30',
    podcastId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    podcastName: 'Synthetic Parent',
    contentKind,
    ...overrides,
  } as ApiEpisode;
}

const podcastAdminFlags = {
  authRoles: ['Curator', 'Admin'] as readonly string[],
  showIndexPodcast: true,
  showDeleteEpisode: true,
};

describe('CuratorPlayableCardComponent', () => {
  let fixture: ComponentFixture<CuratorPlayableCardComponent>;
  let overlay: OverlayContainer;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [CuratorPlayableCardComponent],
      providers: [provideZonelessChangeDetection(), provideRouter([])],
    }).compileComponents();
    fixture = TestBed.createComponent(CuratorPlayableCardComponent);
    overlay = TestBed.inject(OverlayContainer);
  });

  afterEach(() => {
    overlay.ngOnDestroy();
  });

  function host(): HTMLElement {
    return fixture.nativeElement as HTMLElement;
  }

  function parentSubtitleLink(): HTMLAnchorElement | null {
    return host().querySelector('mat-card-subtitle:not(.curator-card__meta) a') as HTMLAnchorElement | null;
  }

  async function openOverflowMenu(): Promise<string[]> {
    const trigger = host().querySelector('button.curator-card__overflow') as HTMLButtonElement;
    expect(trigger).toBeTruthy();
    trigger.click();
    fixture.detectChanges();
    await fixture.whenStable();
    const items = overlay.getContainerElement().querySelectorAll('button[mat-menu-item], .mat-mdc-menu-item');
    // Mat-icon ligature concatenates into menuitem.textContent; assert on the label span only.
    return Array.from(items).map(el => el.querySelector('span')?.textContent?.trim() ?? '');
  }

  async function clickOverflowLabel(label: string): Promise<void> {
    const trigger = host().querySelector('button.curator-card__overflow') as HTMLButtonElement;
    expect(trigger).toBeTruthy();
    trigger.click();
    fixture.detectChanges();
    await fixture.whenStable();
    const items = Array.from(
      overlay.getContainerElement().querySelectorAll('button[mat-menu-item], .mat-mdc-menu-item')
    );
    const match = items.find(el => (el.querySelector('span')?.textContent?.trim() ?? '') === label);
    expect(match).toBeTruthy();
    (match as HTMLButtonElement).click();
    fixture.detectChanges();
    await fixture.whenStable();
  }

  function render(episode: ApiEpisode, inputs: Record<string, unknown> = {}): void {
    fixture.componentRef.setInput('episode', episode);
    for (const [key, value] of Object.entries(inputs)) {
      fixture.componentRef.setInput(key, value);
    }
    fixture.detectChanges();
  }

  it('explains a review subject with the term that matched, the same way discovery review does', async () => {
    render(row('Episode', {
      subjects: ['Qanon'],
      matches: [{ subject: 'Qanon', term: 'QAnon', source: 'Description' }],
    }));
    fixture.detectChanges();
    await fixture.whenStable();
    const tooltip = fixture.debugElement.query(By.directive(MatTooltip)).injector.get(MatTooltip);
    expect(tooltip.message).toBe('matched "QAnon" in description');
    expect(tooltip.disabled).toBe(false);
  });

  it('leaves a review subject as a plain chip when the episode recorded no match terms', async () => {
    render(row('Episode', { subjects: ['Qanon'], matches: [] }));
    fixture.detectChanges();
    await fixture.whenStable();
    const tooltip = fixture.debugElement.query(By.directive(MatTooltip)).injector.get(MatTooltip);
    expect(tooltip.disabled).toBe(true);
  });

  it('renders the film card for Film contentKind', () => {
    render(row('Film'));
    expect(host().querySelector('app-curator-film-card')).not.toBeNull();
    expect(host().querySelector('app-curator-episode-card')).toBeNull();
  });

  it('renders the news card for NewsReport contentKind', () => {
    render(row('NewsReport'));
    expect(host().querySelector('app-curator-news-report-card')).not.toBeNull();
  });

  it('renders the TV card for TvShowEpisode contentKind', () => {
    render(row('TvShowEpisode'));
    expect(host().querySelector('app-curator-tv-show-episode-card')).not.toBeNull();
  });

  it('renders the podcast episode card by default', () => {
    render(row('Episode'));
    expect(host().querySelector('app-curator-episode-card')).not.toBeNull();
    expect(host().querySelector('app-curator-film-card')).toBeNull();
  });

  it('omits a parent subtitle link on a Film row (a film has no parent)', () => {
    render(row('Film', { podcastName: 'Synthetic Film Name' }));
    expect(parentSubtitleLink()).toBeNull();
  });

  it('links a NewsReport parent subtitle to the news hub', () => {
    render(row('NewsReport', { podcastName: 'Synthetic Desk' }));
    const link = parentSubtitleLink();
    expect(link).toBeTruthy();
    expect(link!.getAttribute('href')).toBe('/news/Synthetic%20Desk');
    expect(link!.textContent?.trim()).toBe('Synthetic Desk');
  });

  it('links a TvShowEpisode parent subtitle to the TV hub', () => {
    render(row('TvShowEpisode', { podcastName: 'Synthetic Nightly' }));
    const link = parentSubtitleLink();
    expect(link).toBeTruthy();
    expect(link!.getAttribute('href')).toBe('/tv/Synthetic%20Nightly');
    expect(link!.textContent?.trim()).toBe('Synthetic Nightly');
  });

  it('links an Episode parent subtitle to the podcast hub', () => {
    render(row('Episode', { podcastName: 'Synthetic Show' }));
    const link = parentSubtitleLink();
    expect(link).toBeTruthy();
    expect(link!.getAttribute('href')).toBe('/podcast/Synthetic%20Show');
    expect(link!.textContent?.trim()).toBe('Synthetic Show');
  });

  it('exposes Edit Podcast / Index Podcast / Delete Episode on Episode when curator+admin flags are set', async () => {
    render(row('Episode', { podcastName: 'Synthetic Show' }), podcastAdminFlags);
    const labels = await openOverflowMenu();
    expect(labels).toContain(playableCuratorActionLabel('Episode', 'Edit'));
    expect(labels).toContain(playableCuratorActionLabel('Episode', 'Post'));
    expect(labels).toContain('Edit Podcast');
    expect(labels).toContain('Index Podcast');
    expect(labels).toContain('Delete Episode');
  });

  for (const kind of ['Film', 'NewsReport', 'TvShowEpisode'] as const) {
    it(`keeps ${kind} overflow free of podcast-only Index / Edit Podcast, and offers Delete for Admin`, async () => {
      render(row(kind), podcastAdminFlags);
      const labels = await openOverflowMenu();
      expect(labels).toContain(playableCuratorActionLabel(kind, 'Edit'));
      expect(labels).toContain(playableCuratorActionLabel(kind, 'Post'));
      expect(labels).toContain(playableCuratorActionLabel(kind, 'Delete'));
      expect(labels).not.toContain('Edit Podcast');
      expect(labels).not.toContain('Index Podcast');
      expect(labels).not.toContain('Delete Episode');
    });
  }

  for (const kind of ['Film', 'NewsReport', 'TvShowEpisode'] as const) {
    it(`emits deleteEpisode with contentKind ${kind} on Admin Delete`, async () => {
      const episode = row(kind);
      render(episode, podcastAdminFlags);
      const emissions: Array<{ podcastId?: string; episodeId: string; contentKind?: string | null }> = [];
      fixture.componentInstance.deleteEpisode.subscribe(v => emissions.push(v));
      await clickOverflowLabel(playableCuratorActionLabel(kind, 'Delete'));
      expect(emissions).toEqual([{ episodeId: episode.id, contentKind: kind }]);
    });
  }

  for (const [kind, hub, label] of [
    ['NewsReport', 'news', 'Edit News Outlet'],
    ['TvShowEpisode', 'tv', 'Edit TV Show'],
  ] as const) {
    it(`emits editParent for the ${hub} hub when a curator picks ${label} on a ${kind} row`, async () => {
      const episode = row(kind, { parentName: 'Synthetic Parent Name' });
      render(episode, podcastAdminFlags);
      const emissions: unknown[] = [];
      fixture.componentInstance.editParent.subscribe(v => emissions.push(v));
      await clickOverflowLabel(label);
      expect(emissions).toEqual([{ hub, name: 'Synthetic Parent Name' }]);
    });

    it(`hides ${label} on a ${kind} row when the viewer is not a curator`, async () => {
      render(row(kind), { authRoles: [] });
      const labels = await openOverflowMenu();
      expect(labels).not.toContain(label);
    });
  }

  it('offers Index News Org on a NewsReport review row and emits the outlet name', async () => {
    const episode = row('NewsReport', { parentName: 'Synthetic Desk' });
    render(episode, podcastAdminFlags);
    const emissions: string[] = [];
    fixture.componentInstance.indexNewsOrg.subscribe(v => emissions.push(v));
    const labels = await openOverflowMenu();
    expect(labels).toContain('Index News Org');
    expect(labels).not.toContain('Index Podcast');
    const items = Array.from(
      overlay.getContainerElement().querySelectorAll('button[mat-menu-item], .mat-mdc-menu-item')
    );
    const match = items.find(el => (el.querySelector('span')?.textContent?.trim() ?? '') === 'Index News Org');
    expect(match).toBeTruthy();
    (match as HTMLButtonElement).click();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(emissions).toEqual(['Synthetic Desk']);
  });

  it('hides Index News Org when the review-list index flag is off', async () => {
    render(row('NewsReport', { parentName: 'Synthetic Desk' }), {
      authRoles: ['Curator'],
      showIndexPodcast: false,
    });
    const labels = await openOverflowMenu();
    expect(labels).toContain('Edit News Outlet');
    expect(labels).not.toContain('Index News Org');
  });

  it('does not offer Index News Org on a TV episode', async () => {
    render(row('TvShowEpisode', { parentName: 'Synthetic Nightly' }), podcastAdminFlags);
    const labels = await openOverflowMenu();
    expect(labels).not.toContain('Index News Org');
  });

  it('offers no parent edit on a Film row (a film has no separate parent)', async () => {
    render(row('Film'), podcastAdminFlags);
    const labels = await openOverflowMenu();
    expect(labels).not.toContain('Edit News Outlet');
    expect(labels).not.toContain('Edit TV Show');
  });

  it('emits deleteEpisode with podcastId and contentKind Episode on Admin Delete', async () => {
    const episode = row('Episode', { podcastName: 'Synthetic Show' });
    render(episode, podcastAdminFlags);
    const emissions: Array<{ podcastId?: string; episodeId: string; contentKind?: string | null }> = [];
    fixture.componentInstance.deleteEpisode.subscribe(v => emissions.push(v));
    await clickOverflowLabel('Delete Episode');
    expect(emissions).toEqual([{
      podcastId: episode.podcastId,
      episodeId: episode.id,
      contentKind: 'Episode',
    }]);
  });

  describe('year-only news report (RPP #2024)', () => {
    async function meta(overrides: Partial<ApiEpisode>): Promise<string> {
      // GET episode/{id}: release is 1 January UTC, and releaseYearOnly is present only when true.
      fixture.componentRef.setInput('episode', row('NewsReport', { release: new Date('1979-01-01T00:00:00Z'), ...overrides }));
      fixture.componentRef.setInput('authRoles', ['Curator']);
      fixture.detectChanges();
      await fixture.whenStable();
      return host().querySelector('.curator-card__meta')!.textContent!;
    }

    it('shows the year alone when the episode says releaseYearOnly', async () => {
      const text = await meta({ releaseYearOnly: true });
      expect(text).toContain('1979 [');
      expect(text).not.toContain('Jan');
    });

    it('shows the date and time without the flag', async () => {
      expect(await meta({})).toContain('1 Jan 1979');
    });
  });
});

describe('business rule: a curator card hides a zero runtime (#862)', () => {
  it.each([undefined, 'Film', 'NewsReport', 'TvShowEpisode'])('shows no runtime brackets for %s', async (kind) => {
    await TestBed.configureTestingModule({
      imports: [CuratorPlayableCardComponent],
      providers: [provideZonelessChangeDetection(), provideRouter([])],
    }).compileComponents();
    const fixture = TestBed.createComponent(CuratorPlayableCardComponent);
    fixture.componentRef.setInput('episode', row(kind, { duration: '00:00:00' }));
    fixture.detectChanges();
    const meta = (fixture.nativeElement as HTMLElement).querySelector('.curator-card__meta') as HTMLElement;
    expect(meta.textContent).not.toContain('[');
    expect(meta.textContent).not.toContain('0:00:00');
  });
});
