import type { AddEliminationTermRequest, EliminationTermsResponse } from '@cultpodcasts/contracts';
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

  /** Command: empty 202. The server trims and lower-cases the term. */
  add(term: string) {
    const body: AddEliminationTermRequest = { term };
    return this.http.post<null>(this.url(), body, { context: this.context(), observe: 'response' });
  }

  /** Command: empty 202 (a missing term is a no-op). The term is URL-encoded as a path segment. */
  remove(term: string) {
    return this.http.delete<null>(this.url(term), { context: this.context(), observe: 'response' });
  }
}
