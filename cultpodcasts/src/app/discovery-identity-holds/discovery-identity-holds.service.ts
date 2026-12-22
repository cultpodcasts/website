import { HttpClient, HttpContext, HttpResponse } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import type { DiscoveryIdentityHoldResolveRequest, DiscoveryIdentityHoldsResponse } from '@cultpodcasts/contracts';
import { Observable, tap } from 'rxjs';
import { environment } from '../../environments/environment';
import { AUTH_SCOPE } from '../auth.interceptor';

/**
 * Client for the discovery identity hold routes on the API Worker (RPP #1703, Api #389). The commands answer an
 * empty 202: nothing here binds a command response, callers GET the holds again.
 */
@Injectable({ providedIn: 'root' })
export class DiscoveryIdentityHoldsService {
  private readonly http = inject(HttpClient);

  /** Open holds as of the last list (the Discovery menu badge). */
  readonly count = signal<number>(0);

  private url(path: string): string {
    return new URL(path, environment.api).toString();
  }

  private context(): HttpContext {
    return new HttpContext().set(AUTH_SCOPE, 'curate');
  }

  /** GET /discovery-curation/holds: open holds oldest first and their count. Changes nothing. */
  list(): Observable<DiscoveryIdentityHoldsResponse> {
    return this.http.get<DiscoveryIdentityHoldsResponse>(this.url('/discovery-curation/holds'), {
      context: this.context()
    }).pipe(tap((response) => this.count.set(response.count)));
  }

  resolve(holdId: string, podcastId: string): Observable<HttpResponse<unknown>> {
    const body: DiscoveryIdentityHoldResolveRequest = { podcastId };
    return this.http.post(this.url(`/discovery-curation/holds/${encodeURIComponent(holdId)}/resolve`), body, {
      context: this.context(),
      observe: 'response'
    });
  }

  dismiss(holdId: string): Observable<HttpResponse<unknown>> {
    return this.http.post(this.url(`/discovery-curation/holds/${encodeURIComponent(holdId)}/dismiss`), null, {
      context: this.context(),
      observe: 'response'
    });
  }
}
