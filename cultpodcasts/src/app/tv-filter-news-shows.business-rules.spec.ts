import { SearchResultsFacets } from './search-results-facets.interface';
import { NEWS_SHOW_FACET, kindChipsFilter, withNewsShowTvKind } from './tv-kind-facet';

const NEWS_SHOWS = "contentKind eq 'NewsReport' and newsShowId ne null";

const facetsOf = (kinds: string[], shows = 0): SearchResultsFacets => ({
  contentKind: kinds.map((value) => ({ value, count: 2 })),
  newsShowId: shows ? [{ value: 'show-id', count: shows }] : []
});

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

  it('asks the facet search for one news show', () => {
    expect(NEWS_SHOW_FACET).toBe('newsShowId,count:1');
  });

  it('offers TV when only news-show episodes match', () => {
    expect(chips(withNewsShowTvKind(facetsOf(['NewsReport'], 3)))).toEqual(['NewsReport', 'TvShowEpisode']);
  });

  it('offers no TV when the news reports are all desk reports', () => {
    expect(chips(withNewsShowTvKind(facetsOf(['NewsReport'])))).toEqual(['NewsReport']);
  });

  it('adds no second TV chip when TV-show episodes match too', () => {
    expect(chips(withNewsShowTvKind(facetsOf(['NewsReport', 'TvShowEpisode'], 3))))
      .toEqual(['NewsReport', 'TvShowEpisode']);
  });
});
