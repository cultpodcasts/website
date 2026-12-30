import { SearchResultFacet } from "./search-result-facet.interface";

export interface SearchResultsFacets {
    podcastName?: SearchResultFacet[];
    seriesName?: SearchResultFacet[];
    subjects?: SearchResultFacet[];
    lang?: SearchResultFacet[];
    contentKind?: SearchResultFacet[];
    newsShowId?: SearchResultFacet[];
}


