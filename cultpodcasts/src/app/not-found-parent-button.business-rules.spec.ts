import { PLATFORM_ID, provideZonelessChangeDetection, Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { ActivatedRoute, provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { EpisodeService } from './episode.service';
import { GuidService } from './guid.service';
import { NewsReportComponent } from './news-report/news-report.component';
import { SeoService } from './seo.service';
import { TvShowEpisodeComponent } from './tv-show-episode/tv-show-episode.component';

describe('A not-found page button names where it goes (website#961)', () => {
  const id = '00112233-4455-4677-8899-aabbccddeeff';
  const guids = new GuidService();

  async function buttonText(component: Type<unknown>, kind: 'NewsReport' | 'TvShowEpisode', parents: Record<string, string>) {
    const params = { ...parents, query: guids.toCatalogueShortId(id, kind) };
    await TestBed.configureTestingModule({
      imports: [component],
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([]),
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: ActivatedRoute, useValue: { params: of(params), snapshot: { params } } },
        { provide: EpisodeService, useValue: { GetEpisodeDetailsFromApi: async () => undefined, getPlayableById: async () => undefined } },
        { provide: SeoService, useValue: { AddMetaTags: () => undefined } },
        { provide: MatDialog, useValue: {} },
        { provide: MatSnackBar, useValue: {} },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(component);
    fixture.detectChanges();
    await new Promise(resolve => setTimeout(resolve, 0));
    await fixture.whenStable();
    return (fixture.nativeElement as HTMLElement).querySelector('#cta-button a')?.textContent?.trim();
  }

  it('names the news organisation of a report that is gone', async () => {
    expect(await buttonText(NewsReportComponent, 'NewsReport', { slug: 'Daily Express' })).toBe('Go to Daily Express');
  });

  it('names the news show when the report was under one', async () => {
    expect(await buttonText(NewsReportComponent, 'NewsReport', { slug: 'Daily Express', show: 'Royal Round-up' }))
      .toBe('Go to Royal Round-up');
  });

  it('names the TV show of an episode that is gone', async () => {
    expect(await buttonText(TvShowEpisodeComponent, 'TvShowEpisode', { slug: 'Panorama' })).toBe('Go to Panorama');
  });
});
