import { firstValueFrom } from "rxjs";
import { environment } from "./../environments/environment";
import { ODataService } from "./odata.service";
import { contentKindEquals, escapedOData, normalizePlayableHit } from "./playable-search-hit";
import { SearchRequest } from "./search-request.interface";
import { SearchResult } from "./search-result.interface";

/**
 * The film `/film/{name}` names, through search (website #922). Exact title filter first. The Azure index does not
 * allow a filter on `title` (only the D1 one does), and the filter is case-sensitive, so anything it does not answer
 * is retried as a phrase search matched on the title. Undefined for an unknown name or a failed search.
 * Film names are unique; if two ever shared one, the newest is opened.
 */
export async function findFilmByName(oData: ODataService, name: string): Promise<SearchResult | undefined> {
  if (!name.trim()) {
    return undefined;
  }
  const film = contentKindEquals("Film");
  try {
    const [exact] = await searchFilms(oData, "", `${film} and (title eq '${escapedOData(name)}')`, 1);
    if (exact) {
      return exact;
    }
  } catch (error) {
    console.warn(error);
  }
  try {
    const wanted = comparable(name);
    const hits = await searchFilms(oData, `"${name.replaceAll('"', " ")}"`, film, 50);
    return hits.find(hit => comparable(hit.episodeTitle) === wanted);
  } catch (error) {
    console.error(error);
    return undefined;
  }
}

async function searchFilms(oData: ODataService, search: string, filter: string, top: number): Promise<SearchResult[]> {
  const request: SearchRequest = {
    search,
    filter,
    searchMode: "all",
    queryType: "simple",
    count: false,
    skip: 0,
    top,
    facets: [],
    // Empty keeps the phrase search in relevance order; the filter-only lookup takes the newest.
    orderby: search ? "" : "release desc",
  };
  const data = await firstValueFrom(oData.getEntities<SearchResult>(new URL("/search", environment.api).toString(), request));
  return data.entities.map(normalizePlayableHit);
}

function comparable(title: string): string {
  return title.trim().toLocaleLowerCase("en");
}
