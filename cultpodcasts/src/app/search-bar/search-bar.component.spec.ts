import { Component, provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRouteSnapshot, provideRouter, Router } from '@angular/router';
import { BehaviorSubject, Subject } from 'rxjs';
import { SearchSuggestionsService } from '../search-suggestions.service';
import { SiteService } from '../site.service';
import { SearchBarComponent } from './search-bar.component';

@Component({ template: '' })
class Page {}

/** Everything a search box can be typed into with (website#879): "/" used to split the route. */
const TEXT = "🚨🇬🇹 LEV TAHOR #ALAS7AM (23/12/26)? 100% a;b=c & it's";

describe('SearchBarComponent routes (website#879)', () => {
  let fixture: ComponentFixture<SearchBarComponent>;
  let router: Router;
  let query: string | null;

  beforeEach(async () => {
    query = null;
    await TestBed.configureTestingModule({
      imports: [SearchBarComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([
          { path: '', component: Page },
          { path: 'search/:query', component: Page },
          { path: 'podcast/:podcastName', component: Page },
          { path: 'podcast/:podcastName/:query', component: Page },
          { path: 'subject/:subjectName', component: Page },
          { path: 'subject/:subjectName/:query', component: Page }
        ]),
        { provide: SearchSuggestionsService, useValue: { suggest: async () => [], preload: () => {} } },
        {
          provide: SiteService,
          useValue: {
            currentSiteData: new BehaviorSubject({ query: null, podcast: null, subject: null }),
            searchFocus$: new Subject<void>(),
            getSiteData: () => ({ query }),
            requestSearchFocus: () => {}
          }
        }
      ]
    }).compileComponents();
    router = TestBed.inject(Router);
  });

  async function searchFrom(url: string, text: string): Promise<void> {
    await router.navigateByUrl(url);
    fixture = TestBed.createComponent(SearchBarComponent);
    fixture.detectChanges();
    fixture.componentInstance.search({ value: text, blur: () => {} } as HTMLInputElement);
    await fixture.whenStable();
  }

  function params(): Record<string, string> {
    let route: ActivatedRouteSnapshot = router.routerState.snapshot.root;
    while (route.firstChild) {
      route = route.firstChild;
    }
    return route.params;
  }

  it('searches the whole site for the text as typed', async () => {
    await searchFrom('/', TEXT);
    expect(params()).toEqual({ query: TEXT });
  });

  it('searches within a podcast, keeping a name and text that hold "/"', async () => {
    await searchFrom('/podcast/AC%2FDC%20Show', TEXT);
    expect(params()).toEqual({ podcastName: 'AC/DC Show', query: TEXT });
  });

  it('searches within a subject', async () => {
    await searchFrom('/subject/Cults', TEXT);
    expect(params()).toEqual({ subjectName: 'Cults', query: TEXT });
  });

  it('removing the chip searches the whole site for the current query', async () => {
    query = TEXT;
    await searchFrom('/podcast/Show', '');
    fixture.componentInstance.removeSearchChip();
    await fixture.whenStable();
    expect(params()).toEqual({ query: TEXT });
  });

  it('leaves the page alone for an empty site search, and goes to the podcast for an empty chip search', async () => {
    await searchFrom('/', '');
    expect(router.url).toBe('/');
    await searchFrom('/podcast/Show/old', '');
    expect(router.url).toBe('/podcast/Show');
  });
});
