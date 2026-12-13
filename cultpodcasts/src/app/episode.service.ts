import { Injectable } from '@angular/core';
import { IPageDetails } from './page-details.interface';
import { environment } from './../environments/environment';
import { SearchResult } from './search-result.interface';
import { ODataService } from './odata.service';
import { firstValueFrom } from 'rxjs';
import { HttpClient } from '@angular/common/http';
import { contentKindEquals, isUnknownContentKindField, isUnknownSeriesNameField, normalizePlayableHit, podcastNameEquals, seriesNameEquals, escapedOData } from './playable-search-hit';

/** A name as one page-details path segment: "'" pre-encoded as %27, as the Api expects. */
function pageDetailsSegment(name: string): string {
  return encodeURIComponent(name.replaceAll("'", "%27"));
}

@Injectable({
  providedIn: 'root'
})
export class EpisodeService {
  constructor(
    private oDataService: ODataService,
    private http: HttpClient
  ) { }

  /**
   * SSR meta for an episode / playable: Api `GET /pagedetails/{podcastName}/{id}`. A news report under a NewsShow
   * passes `newsShow` and is asked for as `GET /pagedetails/news/{outlet}/{show}/{id}` (RPP #1652): the Api refuses
   * (400) a report that is not under that show, and the page then canonicalises the URL itself.
   */
  public async getEpisodeDetailsFromKvViaApi(
    episodeId: string,
    podcastName: string,
    newsShow?: string
  ): Promise<IPageDetails | undefined> {
    let host: string = environment.api;
    const path = newsShow
      ? `/pagedetails/news/${pageDetailsSegment(podcastName)}/${pageDetailsSegment(newsShow)}/${episodeId}`
      : `/pagedetails/${pageDetailsSegment(podcastName)}/${episodeId}`;
    return await firstValueFrom(this.http.get<IPageDetails>(new URL(path, host).toString()));
  }

  /**
   * SSR meta for a news outlet / TV show hub: Api `GET /pagedetails/{news|tv}/{name}` (Api #175), or a NewsShow hub
   * `GET /pagedetails/news/{outlet}/{show}` when `show` is given (RPP #1652; unknown show is a 400, never the
   * organisation). Same name encoding as the episode call ("'" pre-encoded as %27). 400 when the hub has no items.
   */
  public async getHubPageDetailsViaApi(hub: "news" | "tv", name: string, show?: string): Promise<IPageDetails | undefined> {
    const path = show
      ? `/pagedetails/${hub}/${pageDetailsSegment(name)}/${pageDetailsSegment(show)}`
      : `/pagedetails/${hub}/${pageDetailsSegment(name)}`;
    return await firstValueFrom(this.http.get<IPageDetails>(new URL(path, environment.api).toString()));
  }

  public async GetEpisodeDetailsFromApi(
    episodeId: string,
    podcastName: string,
    contentKind?: string
  ): Promise<SearchResult | undefined> {
    try {
      return await this.lookupFiltered(episodeId, seriesNameEquals(podcastName), contentKind);
    } catch (error) {
      if (!isUnknownSeriesNameField(error)) {
        throw error;
      }
      return this.lookupFiltered(episodeId, podcastNameEquals(podcastName), contentKind);
    }
  }

  public async getPlayableById(episodeId: string): Promise<SearchResult | undefined> {
    return this.lookupFiltered(episodeId, null);
  }

  private async lookupFiltered(
    episodeId: string,
    nameFilter: string | null,
    contentKind?: string
  ): Promise<SearchResult | undefined> {
    try {
      return await this.fetchPlayable(episodeId, nameFilter, contentKind);
    } catch (error) {
      if (contentKind && isUnknownContentKindField(error)) {
        return this.fetchPlayable(episodeId, nameFilter);
      }
      throw error;
    }
  }

  private async fetchPlayable(
    episodeId: string,
    nameFilter: string | null,
    contentKind?: string
  ): Promise<SearchResult | undefined> {
    const idFilter = `(id eq '${escapedOData(episodeId)}')`;
    const parts = [idFilter];
    if (nameFilter) {
      parts.unshift(nameFilter);
    }
    if (contentKind) {
      parts.unshift(contentKindEquals(contentKind));
    }
    var result = await firstValueFrom(this.oDataService.getEntities<SearchResult>(
      new URL("/search", environment.api).toString(),
      {
        search: "",
        filter: parts.join(" and "),
        searchMode: 'any',
        queryType: 'simple',
        count: false,
        skip: 0,
        top: 20,
        facets: [],
        orderby: "release desc"
      }))
    if (result.status == 200) {
      if (result.entities && result.entities.length == 1) {
        return normalizePlayableHit(result.entities[0]);
      }
    }
    return undefined;
  }
}
