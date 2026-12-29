import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { provideLocationMocks } from '@angular/common/testing';
import { provideZonelessChangeDetection, RESPONSE_INIT } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router, withRouterConfig } from '@angular/router';
import { Observable, of, throwError } from 'rxjs';
import { routes } from './app.routes';
import { GuidService } from './guid.service';
import { ODataService } from './odata.service';
import { SearchRequest } from './search-request.interface';

const id = '00112233-4455-4677-8899-aabbccddeeff';
const fullAddress = `/film/Children%20of%20the%20Cult/${new GuidService().toCatalogueShortId(id, 'Film')}`;

type Search = (request: SearchRequest) => Observable<{ entities: unknown[] }>;

const film = (title: string) => ({ id, title, contentKind: 'Film' });

/** The D1 index: answers the title filter. */
const filterableTitle = (title: string): Search => (request) =>
  of({ entities: request.filter?.includes(`title eq '${title.replaceAll("'", "''")}'`) ? [film(title)] : [] });

/** The Azure index: refuses a filter on title, answers a phrase search. */
const searchableTitleOnly = (title: string): Search => (request) =>
  request.filter?.includes('title eq')
    ? throwError(() => ({ status: 400 }))
    : of({ entities: request.search ? [film('Another film'), film(title)] : [] });

async function open(url: string, search: Search, responseInit?: ResponseInit) {
  const getEntities = vi.fn((_: string, request: SearchRequest) => search(request));
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      provideRouter(routes, withRouterConfig({ urlUpdateStrategy: 'eager' })),
      provideLocationMocks(),
      { provide: ODataService, useValue: { getEntities } },
      ...(responseInit ? [{ provide: RESPONSE_INIT, useValue: responseInit }] : []),
    ],
  });
  const router = TestBed.inject(Router);
  await router.navigateByUrl(url);
  return { url: router.url, getEntities };
}

describe('a film opens from its name alone (website #922)', () => {
  beforeEach(() => vi.spyOn(console, 'warn').mockImplementation(() => undefined));
  afterEach(() => vi.restoreAllMocks());

  const nameAddresses = ['/film/Children%20of%20the%20Cult', '/film/Children%20of%20the%20Cult/'];

  it.each(nameAddresses)('%s leaves for the film full address, with or without a trailing slash', async (address) => {
    const page = await open(address, filterableTitle('Children of the Cult'));
    expect(page.url).toBe(fullAddress);
  });

  it('the film is looked up through search only, among films', async () => {
    const page = await open('/film/Children%20of%20the%20Cult', filterableTitle('Children of the Cult'));
    expect(page.getEntities).toHaveBeenCalledTimes(1);
    const [address, request] = page.getEntities.mock.calls[0];
    expect(address).toMatch(/\/search$/);
    expect(request.filter).toBe("(contentKind eq 'Film') and (title eq 'Children of the Cult')");
  });

  it('a name with an apostrophe is escaped in the search filter', async () => {
    const page = await open(`/film/${encodeURIComponent("Heaven's Gate")}`, filterableTitle("Heaven's Gate"));
    expect(page.url).toMatch(/^\/film\/Heaven's%20Gate\//);
  });

  it('where search cannot filter on title, the film whose title matches the name still opens', async () => {
    const page = await open('/film/children%20of%20the%20cult', searchableTitleOnly('Children of the Cult'));
    expect(page.url).toBe(fullAddress);
  });

  it('a film that merely contains the name is not opened', async () => {
    const page = await open('/film/Children', searchableTitleOnly('Children of the Cult'));
    expect(page.url).toBe('/film/Children');
  });

  it('an unknown name stays on the film page, which reports the film as not found', async () => {
    const page = await open('/film/Nothing', () => of({ entities: [] }));
    expect(page.url).toBe('/film/Nothing');
  });

  it('a failed search stays on the film page rather than breaking navigation', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const page = await open('/film/Nothing', () => throwError(() => ({ status: 503 })));
    expect(page.url).toBe('/film/Nothing');
  });

  it.each(nameAddresses)('a fresh server load of %s answers with a 301 to the full address', async (address) => {
    const responseInit: ResponseInit = {};
    await open(address, filterableTitle('Children of the Cult'), responseInit);
    expect(responseInit.status).toBe(301);
    expect(new Headers(responseInit.headers).get('Location')).toBe(fullAddress);
  });

  it('a fresh load of a film address is rendered by the Pages Worker, not served the static homepage', () => {
    const pages = JSON.parse(readFileSync(join(__dirname, '../_routes.json'), 'utf8')) as { include: string[] };
    expect(pages.include).toContain('/film/*');
  });
});
