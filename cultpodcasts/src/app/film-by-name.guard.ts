import { inject, RESPONSE_INIT } from "@angular/core";
import { CanActivateFn, Router } from "@angular/router";
import { firstValueFrom } from "rxjs";
import { environment } from "./../environments/environment";
import { routerSafePath } from "./attached-episode-redirect";
import { filmPageCommands } from "./catalogue-links";
import { ODataService } from "./odata.service";
import { contentKindEquals, escapedOData } from "./playable-search-hit";
import { SearchRequest } from "./search-request.interface";
import { SearchResult } from "./search-result.interface";

/**
 * `/film/{name}` (website #922): find the film by name through search and leave for its full address
 * `/film/{name}/{short id}` (SSR 301, client redirect). An unknown name, or a failed lookup, stays on the
 * film page, which says the film was not found. Films that share a name open the newest one.
 */
export const redirectFilmByName: CanActivateFn = async (route) => {
  const router = inject(Router);
  const oData = inject(ODataService);
  const responseInit = inject(RESPONSE_INIT, { optional: true });
  if (route.paramMap.get("query")) {
    return true;
  }
  const name = route.paramMap.get("slug") ?? "";
  const film = await findFilm(oData, name);
  if (!film) {
    return true;
  }
  const [root, ...segments] = filmPageCommands(film.title, film.id);
  const target = routerSafePath(`${root}/${segments.map(encodeURIComponent).join("/")}`);
  if (responseInit) {
    responseInit.status = 301;
    const headers = new Headers(responseInit.headers);
    headers.set("Location", target);
    responseInit.headers = headers;
  }
  return router.parseUrl(target);
};

type FilmHit = SearchResult & { title?: string };

/**
 * Exact title filter first. The Azure index does not allow a filter on `title` (only the D1 one does), and the
 * filter is case-sensitive, so anything it does not answer is retried as a phrase search matched on the title.
 */
async function findFilm(oData: ODataService, name: string): Promise<{ id: string; title: string } | undefined> {
  if (!name.trim()) {
    return undefined;
  }
  const film = contentKindEquals("Film");
  try {
    const exact = await searchFilms(oData, "", `${film} and (title eq '${escapedOData(name)}')`, 1);
    if (exact.length) {
      return titled(exact[0]);
    }
  } catch (error) {
    console.warn(error);
  }
  try {
    const wanted = comparable(name);
    const hits = await searchFilms(oData, `"${name.replaceAll('"', " ")}"`, film, 50);
    return hits.map(titled).find(hit => comparable(hit.title) === wanted);
  } catch (error) {
    console.error(error);
    return undefined;
  }
}

async function searchFilms(oData: ODataService, search: string, filter: string, top: number): Promise<FilmHit[]> {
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
  const data = await firstValueFrom(oData.getEntities<FilmHit>(new URL("/search", environment.api).toString(), request));
  return data.entities;
}

function titled(hit: FilmHit): { id: string; title: string } {
  return { id: hit.id, title: hit.title || hit.episodeTitle || "" };
}

function comparable(title: string): string {
  return title.trim().toLocaleLowerCase("en");
}
