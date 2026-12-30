import { Observable, firstValueFrom, of, throwError } from 'rxjs';
import { ODataService } from './odata.service';
import { SearchResultsFacets } from './search-results-facets.interface';
import { kindChipsFilter, withNewsShowTvKind } from './tv-kind-facet';

const NEWS_SHOWS = "contentKind eq 'NewsReport' and newsShowId ne null";

interface Request { filter?: string; search?: string | null; count?: boolean; top?: number }

function service(answer: () => Observable<unknown>) {
  const requests: Request[] = [];
  const odata = {
    getEntitiesWithFacets: (_url: string, request: Request) => {
      requests.push(request);
      return answer();
    }
  } as unknown as ODataService;
  return { odata, requests };
}

const counted = (count: number) => () => of({ metadata: new Map([['count', count]]), entities: [], facets: {} });

const facetsOf = (...values: string[]): SearchResultsFacets =>
  ({ contentKind: values.map((value) => ({ value, count: 2 })) });

const chips = (facets: SearchResultsFacets) => (facets.contentKind ?? []).map((facet) => facet.value);

describe('TV includes TV-show episodes and news-show episodes (website#924)', () => {
  it('matches TV-show episodes or news-show episodes when TV is chosen', () => {
    expect(kindChipsFilter(['TvShowEpisode']))
      .toBe(`(search.in(contentKind, 'TvShowEpisode', '£') or (${NEWS_SHOWS}))`);
  });

  it('keeps the other chosen kinds alongside TV', () => {
    expect(kindChipsFilter(['Film', 'TvShowEpisode']))
      .toBe(`(search.in(contentKind, 'Film£TvShowEpisode', '£') or (${NEWS_SHOWS}))`);
  });

  it('leaves News as every news report, news-show ones included', () => {
    expect(kindChipsFilter(['NewsReport'])).toBe("search.in(contentKind, 'NewsReport', '£')");
  });

  it('filters nothing when no kind is chosen', () => {
    expect(kindChipsFilter([])).toBe('');
  });

  it('offers TV when only news-show episodes match, counting them within the same search', async () => {
    const { odata, requests } = service(counted(3));
    const facets = await firstValueFrom(withNewsShowTvKind(odata, 'q', "lang eq 'fr'", facetsOf('NewsReport')));

    expect(chips(facets)).toEqual(['NewsReport', 'TvShowEpisode']);
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({ search: 'q', filter: `lang eq 'fr' and ${NEWS_SHOWS}`, count: true, top: 0 });
  });

  it('offers no TV when the news reports are all desk reports', async () => {
    const { odata } = service(counted(0));
    const facets = await firstValueFrom(withNewsShowTvKind(odata, null, '', facetsOf('NewsReport')));

    expect(chips(facets)).toEqual(['NewsReport']);
  });

  it('does not ask when TV episodes already match or there is no news', async () => {
    const { odata, requests } = service(counted(3));
    await firstValueFrom(withNewsShowTvKind(odata, null, '', facetsOf('NewsReport', 'TvShowEpisode')));
    await firstValueFrom(withNewsShowTvKind(odata, null, '', facetsOf('Episode', 'Film')));

    expect(requests).toHaveLength(0);
  });

  it('keeps the chips it has when the count fails', async () => {
    const { odata } = service(() => throwError(() => new Error('down')));
    const facets = await firstValueFrom(withNewsShowTvKind(odata, null, '', facetsOf('NewsReport')));

    expect(chips(facets)).toEqual(['NewsReport']);
  });
});
