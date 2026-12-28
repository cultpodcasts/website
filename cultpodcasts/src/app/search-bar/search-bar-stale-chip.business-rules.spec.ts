import { ChangeDetectionStrategy, Component, inject, provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, provideRouter, Router, RouterOutlet, Routes } from '@angular/router';
import { SearchSuggestionsService } from '../search-suggestions.service';
import { SiteService } from '../site.service';
import { SearchBarComponent } from './search-bar.component';

/** A page that never touches SiteService. */
@Component({ template: '', changeDetection: ChangeDetectionStrategy.OnPush })
class SilentPage {}

/** As the real browse and detail pages do: set SiteService from the route params while being activated. */
@Component({ template: '', changeDetection: ChangeDetectionStrategy.OnPush })
class BrowsePage {
  constructor() {
    const site = inject(SiteService);
    inject(ActivatedRoute).params.subscribe(params => {
      site.setQuery(params['query'] && !params['episode'] ? params['query'] : null);
      site.setPodcast(params['podcastName'] ?? null);
      site.setSubject(params['subjectName'] ?? null);
    });
  }
}

@Component({
  imports: [SearchBarComponent, RouterOutlet],
  template: '<app-search-bar></app-search-bar><router-outlet></router-outlet>',
  changeDetection: ChangeDetectionStrategy.OnPush
})
class Shell {}

const EPISODE = '00000000-0000-4000-8000-000000000001';

/** Pages that leave SiteService as they found it. */
const SILENT_PAGES = [
  '/discovery-review/abc',
  '/discovery-submissions',
  '/discovery-submissions/abc',
  '/pending',
  '/elimination-terms',
  '/x-post-order',
  '/tv/some-show',
  '/news/some-outlet',
  '/content/privacy-policy',
  '/unauthorised'
];

const routes: Routes = [
  { path: '', component: SilentPage },
  { path: 'search/:query', component: BrowsePage },
  { path: 'podcast/:podcastName', component: BrowsePage },
  { path: 'podcast/:podcastName/:episode', component: BrowsePage },
  { path: 'subject/:subjectName', component: BrowsePage },
  { path: 'subject/:subjectName/:query', component: BrowsePage },
  { path: '**', component: SilentPage }
];

describe('The search box chip follows the page the reader is on', () => {
  let fixture: ComponentFixture<Shell>;
  let router: Router;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Shell],
      providers: [
        provideZonelessChangeDetection(),
        provideRouter(routes),
        { provide: SearchSuggestionsService, useValue: { suggest: async () => [], preload: () => {} } }
      ]
    }).compileComponents();
    router = TestBed.inject(Router);
    fixture = TestBed.createComponent(Shell);
    fixture.detectChanges();
  });

  async function go(url: string): Promise<void> {
    await router.navigateByUrl(url);
    await fixture.whenStable();
  }

  const chip = () => (fixture.nativeElement as HTMLElement).querySelector('.chiptext')?.textContent?.trim() ?? null;
  const box = () => (fixture.nativeElement as HTMLElement).querySelector('input') as HTMLInputElement;

  async function search(text: string): Promise<void> {
    box().value = text;
    (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('#searchcta')!.click();
    await fixture.whenStable();
  }

  it.each(SILENT_PAGES)('drops the podcast chip on %s and searches the whole site', async url => {
    await go('/podcast/A%20Little%20Bit%20Culty');
    expect(chip()).toBe('A Little Bit Culty');

    await go(url);

    expect(chip()).toBeNull();
    await search('nxivm');
    expect(router.url).toBe('/search/nxivm');
  });

  it('drops a subject chip and its query on a page that owns neither', async () => {
    await go('/subject/Scientology/sea%20org');
    expect(box().value).toBe('sea org');

    await go('/pending');

    expect(chip()).toBeNull();
    expect(box().value).toBe('');
    expect(TestBed.inject(SiteService).getSiteData()).toMatchObject({ query: null, podcast: null, subject: null });
  });

  it('keeps the new query when the search page is reused for another search', async () => {
    await go('/search/a');

    await go('/search/b');

    expect(box().value).toBe('b');
    expect(TestBed.inject(SiteService).getSiteData().query).toBe('b');
  });

  it('keeps the chip an episode page sets while it is being opened', async () => {
    await go('/pending');

    await go(`/podcast/Some%20Show/${EPISODE}`);

    expect(chip()).toBe('Some Show');
  });

  it('keeps the chip when only the fragment changes', async () => {
    await go(`/podcast/Some%20Show/${EPISODE}`);

    await go(`/podcast/Some%20Show/${EPISODE}#top`);

    expect(chip()).toBe('Some Show');
  });

  it('keeps what was typed before the first navigation finished, when there is nothing stale', async () => {
    box().value = 'typed early';

    await go('/pending');

    expect(box().value).toBe('typed early');
  });
});
