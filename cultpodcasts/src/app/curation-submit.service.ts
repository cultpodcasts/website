import type {
  EpisodeUpdateResponse,
  NewsReportNewsShowMoveRequest,
  NewsReportNewsShowMoveResponse,
  NewsShowDto
} from '@cultpodcasts/contracts';
import { HttpClient, HttpContext, HttpResponse } from '@angular/common/http';
import { Observable, catchError, of, throwError } from 'rxjs';
import { Injectable } from '@angular/core';
import { environment } from '../environments/environment';
import { AUTH_SCOPE } from './auth.interceptor';
import { EpisodePost } from './episode-post.interface';
import { AddPodcastPost } from './add-podcast-post.interface';
import { PodcastPostResponse } from './podcast-post-response.interface';
import { PodcastKindTransferRequest } from './podcast-kind-transfer-request.interface';
import {
  PodcastKindTransferJobStatusResponse,
  PodcastKindTransferResponse
} from './podcast-kind-transfer-response.interface';
import { CatalogueParentKind } from './catalogue-parent-kind.enum';
import { EpisodeFilmMoveRequest, EpisodeFilmMoveResponse } from './episode-film-move.interface';
import { podcastGetPath } from './podcast-get-path';
import type { FilmCandidatesResponse } from '@cultpodcasts/contracts';
import { FilmCreateRequest, FilmCreateResponse } from './film-create.interface';
import { EpisodeMergeRequest, EpisodeMergeResponse } from './episode-merge.interface';
import { EpisodeTrailerAttachRequest, EpisodeTrailerAttachResponse } from './episode-trailer-attach.interface';
import { EpisodeTvShowMoveRequest, EpisodeTvShowMoveResponse } from './episode-tv-show-move.interface';
import { EpisodePodcastMoveRequest, EpisodePodcastMoveResponse } from './episode-podcast-move.interface';
import { EpisodeTvShowTrailerAttachRequest, EpisodeTvShowTrailerAttachResponse } from './episode-tv-show-trailer-attach.interface';
import {
  FilmApiDto,
  FilmChangeRequest,
  NewsReportChangeRequest,
  NewsReportDto,
  TvShowEpisodeChangeRequest,
  TvShowEpisodeDto
} from './playable-edit.interface';
import { Person } from './person.interface';
import { SubjectEntity } from './subject-entity.interface';
import { SubjectResponse } from './subject-response.interface';
import { CatalogueHub, hubApiRoot } from './catalogue-hub';
import {
  CatalogueParentChangeRequest,
  CatalogueParentDto,
  NewsOrganisationChangeRequest,
  NewsOrganisationDto,
  TvShowChangeRequest,
  TvShowDto,
  CatalogueParentRenameRequest,
  CatalogueParentRenameResponse
} from './catalogue-parent.interface';
import {
  CatalogueIdentityLookupRequest,
  CatalogueIdentityLookupResponse
} from './catalogue-identity-lookup.interface';
import { Podcast } from './podcast.interface';

/**
 * Shared authenticated catalogue writes used by spinner/send dialogs.
 * Bearer token comes from authInterceptor.
 */
@Injectable({ providedIn: 'root' })
export class CurationSubmitService {
  constructor(private http: HttpClient) {}

  private curateContext(): HttpContext {
    return new HttpContext().set(AUTH_SCOPE, 'curate');
  }

  private adminContext(): HttpContext {
    return new HttpContext().set(AUTH_SCOPE, 'admin');
  }

  patchEpisode(podcastId: string, episodeId: string, changes: EpisodePost) {
    const url = new URL(`/episode/${podcastId}/${episodeId}`, environment.api).toString();
    return this.http.patch<EpisodeUpdateResponse>(url, changes, {
      context: this.curateContext(),
      observe: 'response'
    });
  }

  patchPodcast(podcastId: string, body: AddPodcastPost | unknown) {
    const url = new URL(`/podcast/${encodeURIComponent(podcastId)}`, environment.api).toString();
    return this.http.patch<PodcastPostResponse>(url, body, {
      context: this.curateContext(),
      observe: 'response'
    });
  }

  /** Curator GET of a podcast by guid or name (404 when the row is gone after a kind transfer). */
  getPodcast(podcastId: string, episodeId?: string) {
    const url = new URL(podcastGetPath(podcastId, episodeId), environment.api).toString();
    return this.http.get<Podcast>(url, { context: this.curateContext() });
  }

  postPodcastKind(podcastId: string, targetKind: CatalogueParentKind) {
    const url = new URL(`/podcast/${encodeURIComponent(podcastId)}/kind`, environment.api).toString();
    const body: PodcastKindTransferRequest = { targetKind: targetKind };
    return this.http.post<PodcastKindTransferResponse>(url, body, {
      context: this.curateContext(),
      observe: 'response'
    });
  }

  /** Curator GET of kind-transfer job status (poll after 202 Queued / 409 AlreadyRunning). */
  getPodcastKind(podcastId: string) {
    const url = new URL(`/podcast/${encodeURIComponent(podcastId)}/kind`, environment.api).toString();
    return this.http.get<PodcastKindTransferJobStatusResponse>(url, { context: this.curateContext() });
  }

  /** Moves one podcast episode into a new Film with the same id. */
  postEpisodeToFilm(podcastId: string, episodeId: string, request: EpisodeFilmMoveRequest = {}) {
    const url = new URL(
      `/episode/${encodeURIComponent(podcastId)}/${encodeURIComponent(episodeId)}/film`,
      environment.api).toString();
    return this.http.post<EpisodeFilmMoveResponse>(url, request, {
      context: this.curateContext(),
      observe: 'response'
    });
  }

  /**
   * Curator: merge one or more same-podcast source episodes into the path target (RPP #1471).
   * 202 = command outcome (`targetEpisodeId`, `mergedSourceEpisodeIds`); GET the target for the read model.
   */
  postEpisodeMerge(podcastId: string, episodeId: string, request: EpisodeMergeRequest) {
    const url = new URL(
      `/episode/${encodeURIComponent(podcastId)}/${encodeURIComponent(episodeId)}/merge`,
      environment.api).toString();
    return this.http.post<EpisodeMergeResponse>(url, request, {
      context: this.curateContext(),
      observe: 'response'
    });
  }

  /**
   * Curator: create an empty film from a TMDB / IMDb identity or a title (RPP #1413). 202 = created (`{ filmId, name }`
   * only: GET `film/{id}` for the rest); 200 = identity prompt or cancelled (nothing written).
   */
  postFilm(request: FilmCreateRequest) {
    const url = new URL('/film', environment.api).toString();
    return this.http.post<FilmCreateResponse>(url, request, {
      context: this.curateContext(),
      observe: 'response'
    });
  }

  /** Curator: attach one podcast episode to a film, by id, as a trailer (the episode row is then deleted). */
  postEpisodeAsTrailer(podcastId: string, episodeId: string, filmId: string, title: string | null) {
    const url = new URL(
      `/episode/${encodeURIComponent(podcastId)}/${encodeURIComponent(episodeId)}/trailer`,
      environment.api).toString();
    const body: EpisodeTrailerAttachRequest = title ? { filmId, title } : { filmId };
    return this.http.post<EpisodeTrailerAttachResponse>(url, body, {
      context: this.curateContext(),
      observe: 'response'
    });
  }

  /**
   * Curator: attach one podcast episode as a trailer of the film named in the request, creating that film when no
   * film has the name (RPP #1418). 200 = identity prompt or cancelled (nothing written); 202 = attached.
   */
  postEpisodeAsTrailerCreatingFilm(podcastId: string, episodeId: string, request: EpisodeTrailerAttachRequest) {
    const url = new URL(
      `/episode/${encodeURIComponent(podcastId)}/${encodeURIComponent(episodeId)}/trailer`,
      environment.api).toString();
    return this.http.post<EpisodeTrailerAttachResponse>(url, { ...request, createFilm: true }, {
      context: this.curateContext(),
      observe: 'response'
    });
  }

  /**
   * Curator: attach one podcast episode as a trailer / clip of a TV show, by `tvShowId`, or by `createShow` + `tvShowName`
   * (the show with that name, created when none has it; RPP #1412). 202 = attached (a command outcome, not the show);
   * the episode row is then deleted.
   */
  postEpisodeAsTvShowTrailer(podcastId: string, episodeId: string, request: EpisodeTvShowTrailerAttachRequest) {
    const url = new URL(
      `/episode/${encodeURIComponent(podcastId)}/${encodeURIComponent(episodeId)}/tvshow-trailer`,
      environment.api).toString();
    return this.http.post<EpisodeTvShowTrailerAttachResponse>(url, request, {
      context: this.curateContext(),
      observe: 'response'
    });
  }

  /** Curator: move one podcast episode into an existing or new TV show with the same id (the episode row is then deleted). */
  postEpisodeToTvShow(podcastId: string, episodeId: string, request: EpisodeTvShowMoveRequest) {
    const url = new URL(
      `/episode/${encodeURIComponent(podcastId)}/${encodeURIComponent(episodeId)}/tvshow`,
      environment.api).toString();
    return this.http.post<EpisodeTvShowMoveResponse>(url, request, {
      context: this.curateContext(),
      observe: 'response'
    });
  }

  /** Admin: re-parent one podcast episode under another podcast (same id / shortId; RPP #1670). */
  postEpisodeToPodcast(podcastId: string, episodeId: string, request: EpisodePodcastMoveRequest) {
    const url = new URL(
      `/episode/${encodeURIComponent(podcastId)}/${encodeURIComponent(episodeId)}/podcast`,
      environment.api).toString();
    return this.http.post<EpisodePodcastMoveResponse>(url, request, {
      context: this.adminContext(),
      observe: 'response'
    });
  }

  /** Curator: move one news report into an existing or new TV show (same id; RPP #1368). Same body and outcome as the episode move. */
  postNewsReportToTvShow(reportId: string, request: EpisodeTvShowMoveRequest) {
    const url = new URL(`/newsreport/${encodeURIComponent(reportId)}/tvshow`, environment.api).toString();
    return this.http.post<EpisodeTvShowMoveResponse>(url, request, {
      context: this.curateContext(),
      observe: 'response'
    });
  }

  /** Curator: move one news report into a new film (same id; RPP #1368). Same body, identity prompt and outcome as the episode move. */
  postNewsReportToFilm(reportId: string, request: EpisodeFilmMoveRequest = {}) {
    const url = new URL(`/newsreport/${encodeURIComponent(reportId)}/film`, environment.api).toString();
    return this.http.post<EpisodeFilmMoveResponse>(url, request, {
      context: this.curateContext(),
      observe: 'response'
    });
  }

  /** Curator: the shows of a news organisation (RPP #1946), the targets of a report move. */
  getNewsOrganisationShows(newsOrganisationId: string) {
    const url = new URL(`/newsorganisation/${encodeURIComponent(newsOrganisationId)}/shows`, environment.api).toString();
    return this.http.get<NewsShowDto[]>(url, { context: this.curateContext() });
  }

  /**
   * Curator: move news reports onto a news show of their organisation, keeping their ids (RPP #1644). A command
   * outcome, not the report: 202 on success; 404 / 409 carry the per-id lists (nothing written).
   */
  postNewsReportsToNewsShow(newsShowId: string, request: NewsReportNewsShowMoveRequest) {
    const url = new URL(`/newsshow/${encodeURIComponent(newsShowId)}/reports/move`, environment.api).toString();
    return this.http.post<NewsReportNewsShowMoveResponse>(url, request, {
      context: this.curateContext(),
      observe: 'response'
    });
  }

  /** Curator: clear the news show on news reports (back to the desk, RPP #1644). Same body and outcome as the move. */
  postNewsReportsClearNewsShow(request: NewsReportNewsShowMoveRequest) {
    const url = new URL('/newsshow/reports/clear', environment.api).toString();
    return this.http.post<NewsReportNewsShowMoveResponse>(url, request, {
      context: this.curateContext(),
      observe: 'response'
    });
  }

  /** Curator GET of a news report by guid: playable fields plus the outlet id and name. */
  getNewsReport(reportId: string) {
    const url = new URL(`/newsreport/${encodeURIComponent(reportId)}`, environment.api).toString();
    return this.http.get<NewsReportDto>(url, { context: this.curateContext() });
  }

  /** PATCH only the changed playable fields: 202 with the episode-style update body. */
  patchNewsReport(reportId: string, body: NewsReportChangeRequest) {
    const url = new URL(`/newsreport/${encodeURIComponent(reportId)}`, environment.api).toString();
    return this.http.patch<EpisodeUpdateResponse | null>(url, body, {
      context: this.curateContext(),
      observe: 'response'
    });
  }

  /** Curator GET of a TV-show episode by guid: playable fields, show id/name, and IMDb / TheTVDB. */
  getTvShowEpisode(episodeId: string) {
    const url = new URL(`/tvshowepisode/${encodeURIComponent(episodeId)}`, environment.api).toString();
    return this.http.get<TvShowEpisodeDto>(url, {
      context: this.curateContext()
    });
  }

  patchTvShowEpisode(episodeId: string, body: TvShowEpisodeChangeRequest) {
    const url = new URL(`/tvshowepisode/${encodeURIComponent(episodeId)}`, environment.api).toString();
    return this.http.patch<EpisodeUpdateResponse | null>(url, body, {
      context: this.curateContext(),
      observe: 'response'
    });
  }

  /**
   * Curator GET of existing films ranked for one episode (RPP #2058). Without `q` the server searches with the
   * episode's title; `q` is typed words, or a film, IMDb or TMDB id or URL.
   */
  getFilmCandidates(podcastId: string, episodeId: string, q: string | null, limit: number) {
    const url = new URL(
      `/episode/${encodeURIComponent(podcastId)}/${encodeURIComponent(episodeId)}/film-candidates`, environment.api);
    if (q) {
      url.searchParams.set('q', q);
    }
    url.searchParams.set('limit', String(limit));
    return this.http.get<FilmCandidatesResponse>(url.toString(), { context: this.curateContext() });
  }

  /**
   * Curator GET of existing films ranked for one discovery result (RPP #2058); `carriesFilms` says whether to ask.
   * 404 when the result is not in the queue, and until the route is deployed.
   */
  getDiscoveryFilmCandidates(resultId: string, q: string | null, limit: number) {
    const url = new URL(`/discovery-curation/${encodeURIComponent(resultId)}/film-candidates`, environment.api);
    if (q) {
      url.searchParams.set('q', q);
    }
    url.searchParams.set('limit', String(limit));
    return this.http.get<FilmCandidatesResponse>(url.toString(), { context: this.curateContext() });
  }

  /** Curator GET of a film by guid: publisher fields (name, publisher, …), playable fields and IMDb. */
  getFilm(filmId: string) {
    const url = new URL(`/film/${encodeURIComponent(filmId)}`, environment.api).toString();
    return this.http.get<FilmApiDto>(url, { context: this.curateContext() });
  }

  /** PATCH only the changed film fields (never `title`; renames are admin-only): 202 with the episode-style body. */
  patchFilm(filmId: string, body: FilmChangeRequest) {
    const url = new URL(`/film/${encodeURIComponent(filmId)}`, environment.api).toString();
    return this.http.patch<EpisodeUpdateResponse | null>(url, body, {
      context: this.curateContext(),
      observe: 'response'
    });
  }

  /** Published people list for the guest selects. A 404 (nothing published yet) is an empty list. */
  getPeople() {
    const url = new URL('/people', environment.api).toString();
    return this.http.get<Person[]>(url, { context: this.curateContext() }).pipe(
      catchError((err) => (err?.status === 404 ? of([] as Person[]) : throwError(() => err)))
    );
  }

  /** Subject names for the subject selects (same endpoint as the podcast edit dialog). */
  getSubjects() {
    const url = new URL('/subjects', environment.api).toString();
    return this.http.get<{ name: string }[]>(url, { context: this.curateContext() });
  }

  /** Language code → name map for the language select (same endpoint as the podcast edit dialog). */
  getLanguages() {
    const url = new URL('/languages', environment.api).toString();
    return this.http.get<Record<string, string>>(url, { context: this.curateContext() });
  }

  /**
   * GET a news outlet / TV show by guid or route-form name (curate): the one read path for both. A news outlet is a
   * {@link NewsOrganisationDto} (shared fields plus its additional YouTube channels). A TV show is a
   * {@link TvShowDto}: the shared fields plus its `trailers` (RPP #1412), which have no other source because a TV show
   * has no search document. A hub known only as a {@link CatalogueHub} gets the shared fields.
   */
  getCatalogueParent(hub: 'tv', identifier: string): Observable<TvShowDto>;
  getCatalogueParent(hub: 'news', identifier: string): Observable<NewsOrganisationDto>;
  getCatalogueParent(hub: CatalogueHub, identifier: string): Observable<CatalogueParentDto | NewsOrganisationDto | TvShowDto>;
  getCatalogueParent(hub: CatalogueHub, identifier: string): Observable<CatalogueParentDto | NewsOrganisationDto | TvShowDto> {
    const url = new URL(`/${hubApiRoot(hub)}/${encodeURIComponent(identifier)}`, environment.api).toString();
    return this.http.get<CatalogueParentDto | NewsOrganisationDto | TvShowDto>(url, { context: this.curateContext() });
  }

  /** Edit-time Identity tab probe (does not write Cosmos). */
  lookupCatalogueIdentity(body: CatalogueIdentityLookupRequest) {
    const url = new URL(`/catalogue/identity/lookup`, environment.api).toString();
    return this.http.post<CatalogueIdentityLookupResponse>(url, body, {
      context: this.curateContext()
    });
  }

  /** PATCH a news outlet / TV show by guid (curate): 202, empty body. */
  patchCatalogueParent(hub: CatalogueHub, id: string, body: CatalogueParentChangeRequest | NewsOrganisationChangeRequest | TvShowChangeRequest) {
    const url = new URL(`/${hubApiRoot(hub)}/${encodeURIComponent(id)}`, environment.api).toString();
    return this.http.patch(url, body, {
      context: this.curateContext(),
      observe: 'response'
    });
  }

  /** Admin rename (separate from the edit PATCH). The KV redirect `news/{old}` / `tv/{old}` is written by Azure. */
  renameCatalogueParent(hub: CatalogueHub, identifier: string, newName: string) {
    const url = new URL(`/${hubApiRoot(hub)}/name/${encodeURIComponent(identifier)}`, environment.api).toString();
    const body: CatalogueParentRenameRequest = { newName };
    return this.http.post<CatalogueParentRenameResponse>(url, body, {
      context: this.adminContext(),
      observe: 'response'
    });
  }

  getPerson(name: string) {
    const url = new URL(`/person/${encodeURIComponent(name)}`, environment.api).toString();
    return this.http.get<Person>(url, {
      context: this.curateContext()
    });
  }

  createPerson(body: unknown): Observable<HttpResponse<null>> {
    const url = new URL(`/person`, environment.api).toString();
    return this.http.post<null>(url, body, {
      context: this.curateContext(),
      observe: 'response'
    });
  }

  patchPerson(personId: string, body: unknown) {
    const url = new URL(`/person/${personId}`, environment.api).toString();
    return this.http.patch(url, body, {
      context: this.curateContext(),
      observe: 'response'
    });
  }

  getSubject(name: string) {
    const url = new URL(`/subject/${encodeURIComponent(name)}`, environment.api).toString();
    return this.http.get<SubjectResponse>(url, {
      context: this.curateContext()
    });
  }

  createSubject(body: SubjectEntity): Observable<HttpResponse<null>> {
    const url = new URL(`/subject`, environment.api).toString();
    return this.http.post<null>(url, body, {
      context: this.curateContext(),
      observe: 'response'
    });
  }

  patchSubject(subjectId: string, body: unknown) {
    const url = new URL(`/subject/${subjectId}`, environment.api).toString();
    return this.http.patch(url, body, {
      context: this.curateContext(),
      observe: 'response'
    });
  }
}