import { CataloguePlayableKind } from './catalogue-playable-kind.enum';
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

/** Ask for this with the kind facet: any bucket means news-show episodes match. */
export const NEWS_SHOW_FACET = 'newsShowId,count:1';

/**
 * The kind facet counts `contentKind` alone, so it has no TV bucket when only news-show episodes match. Adds the
 * TV bucket when the `newsShowId` facet of the same response has a bucket; its count is not the TV total, and
 * the chips show none.
 */
export function withNewsShowTvKind(facets: SearchResultsFacets): SearchResultsFacets {
  const kinds = facets.contentKind ?? [];
  const show = facets.newsShowId?.[0];
  if (!show || kinds.some((facet) => facet.value === TV_KIND && facet.count > 0)) {
    return facets;
  }
  return { ...facets, contentKind: [...kinds, { value: TV_KIND, count: show.count }] };
}
