import type { AddEliminationTermRequest, EliminationTermMatchesResponse, EliminationTermsResponse } from '@cultpodcasts/contracts';
import { HttpClient, HttpContext } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { environment } from '../../environments/environment';
import { AUTH_SCOPE } from '../auth.interceptor';

/**
 * Admin calls on the elimination terms (Worker `/elimination-terms`, RPP #1975). The query returns the list; the two
 * commands answer an empty 202 and never the list, so callers GET again after one (CQRS).
 */
@Injectable({ providedIn: 'root' })
export class EliminationTermsService {
  private readonly http = inject(HttpClient);

  private context(): HttpContext {
    return new HttpContext().set(AUTH_SCOPE, 'admin');
  }

  private url(term?: string): string {
    const path = term === undefined ? '/elimination-terms' : `/elimination-terms/${encodeURIComponent(term)}`;
    return new URL(path, environment.api).toString();
  }

  /** Query: the stored terms (lower-cased, distinct, sorted). */
  list() {
    return this.http.get<EliminationTermsResponse>(this.url(), { context: this.context() });
  }

  /** Query: how many stored items a retroactive add of the term would mark removed (RPP #2120). */
  matches(term: string) {
    return this.http.get<EliminationTermMatchesResponse>(`${this.url(term)}/matches`, { context: this.context() });
  }

  /**
   * Command: empty 202. The server trims and lower-cases the term. With `applyRetroactively` it also queues the removal
   * of stored matches of any age, and answers 503 when the term was saved but that job was not queued.
   */
  add(term: string, applyRetroactively = false) {
    const body: Pick<AddEliminationTermRequest, 'term'> & Partial<AddEliminationTermRequest> =
      applyRetroactively ? { term, applyRetroactively } : { term };
    return this.http.post<null>(this.url(), body, { context: this.context(), observe: 'response' });
  }

  /** Command: empty 202 (a missing term is a no-op). The term is URL-encoded as a path segment. */
  remove(term: string) {
    return this.http.delete<null>(this.url(term), { context: this.context(), observe: 'response' });
  }
}
