import { Observable, catchError, map, of } from 'rxjs';
import { environment } from '../environments/environment';
import { CataloguePlayableKind } from './catalogue-playable-kind.enum';
import { ODataService } from './odata.service';
import { SearchResult } from './search-result.interface';
import { SearchResultsFacets } from './search-results-facets.interface';

/**
 * website#924: TV means TV-show episodes and news-show episodes. A news-show episode is a `NewsReport` with a
 * `newsShowId`; it stays under News as well. Desk reports (no show) are News only.
 */
const TV_KIND: string = CataloguePlayableKind.TvShowEpisode;
const NEWS_KIND: string = CataloguePlayableKind.NewsReport;

/** OData filter for news-show episodes. */
export const NEWS_SHOW_EPISODE_FILTER = `contentKind eq '${NEWS_KIND}' and newsShowId ne null`;

/** The filter clause for the selected Kind chips; empty when none are selected. */
export function kindChipsFilter(kinds: string[]): string {
  if (kinds.length === 0) {
    return '';
  }
  const chosen = `search.in(contentKind, '${kinds.map((kind) => kind.replaceAll("'", "''")).join('£')}', '£')`;
  return kinds.includes(TV_KIND) ? `(${chosen} or (${NEWS_SHOW_EPISODE_FILTER}))` : chosen;
}

/**
 * The kind facet counts `contentKind` alone, so it has no TV bucket when only news-show episodes match. When there
 * are news reports but no TV bucket, count the news-show episodes for `search` and `filter` and add the TV bucket if
 * there are any. Emits the facets unchanged otherwise, including when that count fails.
 */
export function withNewsShowTvKind(
  odata: ODataService,
  search: string | null,
  filter: string | null | undefined,
  facets: SearchResultsFacets
): Observable<SearchResultsFacets> {
  const kinds = facets.contentKind ?? [];
  const has = (kind: string) => kinds.some((facet) => facet.value === kind && facet.count > 0);
  if (!has(NEWS_KIND) || has(TV_KIND)) {
    return of(facets);
  }
  return odata.getEntitiesWithFacets<SearchResult>(
    new URL('/search', environment.api).toString(),
    {
      search,
      filter: filter ? `${filter} and ${NEWS_SHOW_EPISODE_FILTER}` : NEWS_SHOW_EPISODE_FILTER,
      searchMode: 'any',
      queryType: 'simple',
      count: true,
      skip: 0,
      top: 0,
      facets: [],
      orderby: ''
    }).pipe(
      map((data) => {
        const count: number = data.metadata.get('count') ?? 0;
        return count > 0 ? { ...facets, contentKind: [...kinds, { value: TV_KIND, count }] } : facets;
      }),
      catchError((e) => {
        console.error(e);
        return of(facets);
      }));
}
