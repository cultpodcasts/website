import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, provideRouter } from '@angular/router';
import { PLATFORM_ID, provideZonelessChangeDetection, Type } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { of } from 'rxjs';
import { EpisodeService } from './episode.service';
import { GuidService } from './guid.service';
import { SeoService } from './seo.service';
import { FilmPageComponent } from './film-page/film-page.component';
import { TvShowEpisodeComponent } from './tv-show-episode/tv-show-episode.component';
import { NewsReportComponent } from './news-report/news-report.component';

const id = '00112233-4455-4677-8899-aabbccddeeff';

async function renderMissingPage(
  component: Type<unknown>,
  params: Record<string, string> = { slug: 'Synthetic', query: 'synthetic-short-id' },
  episodeId = id,
): Promise<HTMLElement> {
  await TestBed.configureTestingModule({
    imports: [component],
    providers: [
      provideZonelessChangeDetection(),
      provideRouter([]),
      { provide: PLATFORM_ID, useValue: 'browser' },
      { provide: ActivatedRoute, useValue: { params: of(params), queryParams: of({}), snapshot: { params } } },
      { provide: GuidService, useValue: { parseCatalogueShortId: () => ({ id: episodeId, contentKind: null }), getEpisodeUuid: () => episodeId } },
      { provide: SeoService, useValue: { AddMetaTags: () => undefined } },
      { provide: EpisodeService, useValue: { GetEpisodeDetailsFromApi: async () => undefined, getPlayableById: async () => undefined } },
      { provide: MatDialog, useValue: { open: vi.fn() } },
      { provide: MatSnackBar, useValue: { open: vi.fn() } },
    ],
  }).compileComponents();
  const fixture = TestBed.createComponent(component);
  fixture.detectChanges();
  await fixture.whenStable();
  await new Promise(resolve => setTimeout(resolve));
  fixture.detectChanges();
  return fixture.nativeElement as HTMLElement;
}

async function renderMissing(component: Type<unknown>, params?: Record<string, string>, episodeId?: string): Promise<string> {
  const page = await renderMissingPage(component, params, episodeId);
  return page.querySelector('.browse-empty h2')?.textContent?.trim() ?? '';
}

describe('kind-specific not-found text', () => {
  it('a missing film says Film not found', async () => {
    expect(await renderMissing(FilmPageComponent)).toBe('Film not found.');
  });

  it('a missing film links to film search, because a film has no parent hub to try', async () => {
    const page = await renderMissingPage(FilmPageComponent);
    const link = page.querySelector<HTMLAnchorElement>('.browse-empty #cta-button a');
    expect(link?.textContent?.trim()).toBe('Search films');
    expect(link?.getAttribute('href')).toBe('/search/*#kind=Film');
  });

  it('a film name that opened no film says Film not found', async () => {
    expect(await renderMissing(FilmPageComponent, { slug: 'Nothing' }, '')).toBe('Film not found.');
  });

  it('a missing TV show episode says TV episode not found', async () => {
    expect(await renderMissing(TvShowEpisodeComponent)).toBe('TV episode not found.');
  });

  it('a missing news report says News report not found', async () => {
    expect(await renderMissing(NewsReportComponent)).toBe('News report not found.');
  });
});
