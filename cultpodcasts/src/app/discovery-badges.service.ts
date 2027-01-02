import { HttpClient, HttpContext } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, tap } from 'rxjs';
import { environment } from '../environments/environment';
import { AUTH_SCOPE } from './auth.interceptor';
import { DiscoveryIdentityHoldsService } from './discovery-identity-holds/discovery-identity-holds.service';
import { DiscoverySubmissionsService } from './discovery-supervision/discovery-submissions.service';

/**
 * Body of the Worker's badge counts query (Api#576). A number is the caller's count, null means unknown, and a
 * count the caller has no badge for is left out.
 */
export interface DiscoveryBadges {
  pendingSubmissions?: number | null;
  openHolds?: number | null;
}

/** Access-token scopes for the counts: holds need `curate`, the review queue `supervise` or `admin`. */
const DISCOVERY_BADGES_SCOPE = 'curate curate:supervised supervise admin';

/**
 * The toolbar's two Discovery badge counts, read from the edge (#919) so the repeating check does not call Azure.
 * The lists still set the same counts when their pages fetch them.
 */
@Injectable({ providedIn: 'root' })
export class DiscoveryBadgesService {
  private readonly http = inject(HttpClient);
  private readonly submissions = inject(DiscoverySubmissionsService);
  private readonly holds = inject(DiscoveryIdentityHoldsService);

  /** GET /discovery-badges. Changes nothing on the server; an unknown count keeps the last one shown. */
  refresh(): Observable<DiscoveryBadges> {
    return this.http.get<DiscoveryBadges>(new URL('/discovery-badges', environment.api).toString(), {
      context: new HttpContext().set(AUTH_SCOPE, DISCOVERY_BADGES_SCOPE)
    }).pipe(tap(badges => {
      if (typeof badges.pendingSubmissions === 'number') {
        this.submissions.pendingCount.set(badges.pendingSubmissions);
      }
      if (typeof badges.openHolds === 'number') {
        this.holds.count.set(badges.openHolds);
      }
    }));
  }
}
