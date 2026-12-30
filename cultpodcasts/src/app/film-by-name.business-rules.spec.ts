import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Observable, of, throwError } from 'rxjs';
import { catalogueShareUrl, cataloguePlayableLink, filmPageCommands, movedKindRedirect } from './catalogue-links';
import { findFilmByName } from './film-by-name';
import { GuidService } from './guid.service';
import { renamedSeriesRedirect } from './kv-redirect';
import { ODataService } from './odata.service';
import { SearchRequest } from './search-request.interface';
import { SearchResult } from './search-result.interface';

const id = '00112233-4455-4677-8899-aabbccddeeff';
const guids = new GuidService();
const origin = 'https://cultpodcasts.com';
const nameAddress = '/film/Children%20of%20the%20Cult';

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

async function find(name: string, search: Search) {
  const getEntities = vi.fn((_: string, request: SearchRequest) => search(request));
  const found = await findFilmByName({ getEntities } as unknown as ODataService, name);
  return { found, getEntities };
}

const card = { id, contentKind: 'Film', episodeTitle: 'Children of the Cult', podcastName: '' } as SearchResult;

describe('a film is addressed by its name alone (website #922)', () => {
  beforeEach(() => vi.spyOn(console, 'warn').mockImplementation(() => undefined));
  afterEach(() => vi.restoreAllMocks());

  it('the name is looked up through search only, among films', async () => {
    const { found, getEntities } = await find('Children of the Cult', filterableTitle('Children of the Cult'));
    expect(found?.id).toBe(id);
    expect(getEntities).toHaveBeenCalledTimes(1);
    const [address, request] = getEntities.mock.calls[0];
    expect(address).toMatch(/\/search$/);
    expect(request.filter).toBe("(contentKind eq 'Film') and (title eq 'Children of the Cult')");
  });

  it('a name with an apostrophe is escaped in the search filter', async () => {
    expect((await find("Heaven's Gate", filterableTitle("Heaven's Gate"))).found?.id).toBe(id);
  });

  it('where search cannot filter on title, the film whose title matches the name is found', async () => {
    const { found } = await find('children of the cult', searchableTitleOnly('Children of the Cult'));
    expect(found?.episodeTitle).toBe('Children of the Cult');
  });

  it('a film that merely contains the name is not opened', async () => {
    expect((await find('Children', searchableTitleOnly('Children of the Cult'))).found).toBeUndefined();
  });

  it('a failed search finds no film', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect((await find('Nothing', () => throwError(() => ({ status: 503 })))).found).toBeUndefined();
  });

  it('site links and shares use the name address, with no id', () => {
    expect(filmPageCommands('Children of the Cult')).toEqual(['/film', 'Children of the Cult']);
    expect(cataloguePlayableLink(card)).toEqual(['/film', 'Children of the Cult']);
    expect(catalogueShareUrl(card, origin, 'https://s.cultpodcasts.com')).toBe(`${origin}${nameAddress}`);
  });

  it('an old link with an id redirects to the name address', () => {
    const old = `${nameAddress}/${guids.toCatalogueShortId(id, 'Film')}`;
    expect(movedKindRedirect(old, card, guids)).toBe(nameAddress);
  });

  it.each([nameAddress, `${nameAddress}/`])('%s is already the film address and does not redirect', (address) => {
    expect(movedKindRedirect(address, card, guids)).toBeNull();
  });

  it.each([`/film/Old`, `/film/Old/`, `/film/Old/shortid`])('%s of a renamed film redirects to the new name', async (path) => {
    const kv = { get: async (key: string) => (key === 'film/Old' ? 'New Name' : null) };
    expect((await renamedSeriesRedirect(new URL(origin + path), kv))?.href).toBe(`${origin}/film/New%20Name`);
  });

  it('a fresh load of a film address is rendered by the Pages Worker, not served the static homepage', () => {
    const pages = JSON.parse(readFileSync(join(__dirname, '../_routes.json'), 'utf8')) as { include: string[] };
    expect(pages.include).toContain('/film/*');
  });
});
