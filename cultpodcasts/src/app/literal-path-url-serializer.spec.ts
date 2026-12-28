import { Component, provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, provideRouter, Router, UrlSerializer } from '@angular/router';
import { beforeEach, describe, expect, it } from 'vitest';
import { appConfig } from './app.config';
import { LiteralPathUrlSerializer } from './literal-path-url-serializer';
import { renamedSeriesRedirect } from './kv-redirect';

@Component({ template: '' })
class PageComponent { }

describe('an incoming address with bare brackets or a semicolon (#910)', () => {
  let router: Router;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([
          { path: 'podcast/:podcastName', component: PageComponent },
          { path: 'podcast/:podcastName/:query', component: PageComponent },
        ]),
        { provide: UrlSerializer, useClass: LiteralPathUrlSerializer },
      ],
    });
    router = TestBed.inject(Router);
  });

  async function open(url: string) {
    expect(await router.navigateByUrl(url)).toBe(true);
    let route: ActivatedRoute = router.routerState.root;
    while (route.firstChild) {
      route = route.firstChild;
    }
    return route.snapshot;
  }

  it('is what the app uses', () => {
    expect(appConfig.providers).toContainEqual({ provide: UrlSerializer, useClass: LiteralPathUrlSerializer });
  });

  it('keeps them as part of the podcast name', async () => {
    const page = await open('/podcast/Show%20(Extra);%20Two/abc');
    expect(page.params).toEqual({ podcastName: 'Show (Extra); Two', query: 'abc' });
  });

  it('opens the address a podcast rename builds', async () => {
    const target = await renamedSeriesRedirect(new URL('https://example.test/podcast/Old/abc'),
      { get: async () => 'New (UK)' });
    const page = await open(target!.pathname);
    expect(page.params).toEqual({ podcastName: 'New (UK)', query: 'abc' });
  });

  it('leaves the query string and fragment alone', async () => {
    const page = await open('/podcast/A%20(B)?q=(x);y#show=(z)');
    expect(page.params['podcastName']).toBe('A (B)');
    expect(page.queryParams).toEqual({ q: '(x);y' });
    expect(page.fragment).toBe('show=(z)');
  });
});
