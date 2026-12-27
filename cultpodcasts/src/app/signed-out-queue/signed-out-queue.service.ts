import { HttpClient, HttpContext } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { environment } from '../../environments/environment';
import { AUTH_SCOPE } from '../auth.interceptor';

/** One unpromoted link sent by a signed-out caller. */
export interface SignedOutSubmission {
  id: number;
  url: string;
  createdAt: string;
  /** How many times the same link was sent, and when first (Api#518). `createdAt` is the newest. */
  count?: number;
  firstCreatedAt?: string;
}

/** Look-only answer of what a link is and what promoting it would do (Api#520, RPP #2174). */
export interface SignedOutPromotePreview {
  outcome: 'NewItem' | 'AlreadyInCatalogue' | 'AlreadyAwaitingReview' | 'Rejected' | 'Unknown';
  readable: boolean;
  title?: string;
  publisher?: string;
  thumbnail?: string;
  contentKind?: 'Episode' | 'TvShowEpisode' | 'Film' | 'NewsReport';
  existing?: { id?: string; title?: string; parentName?: string };
  submitWouldAddLink: boolean;
  parent?: { mode: 'Existing' | 'New' | 'Ambiguous'; kind: 'Podcast' | 'TvShow' | 'NewsOrganisation' | 'NewsShow'; id?: string; name?: string };
  stagedSubmissionId?: string;
  needsAnswers: string[];
  message?: string;
}

export interface SignedOutSubmissionList {
  submissions: SignedOutSubmission[];
  hasMore: boolean;
}

export interface SignedOutPromoteOutcome {
  outcome: 'Staged' | 'AlreadyStaged' | 'AlreadyInCatalogue' | 'AlreadyPromoted' | 'Rejected' | 'InProgress';
  staged?: { id: string };
  message?: string;
}

/**
 * The signed-out submit queue (Worker `/signed-out-submissions`, Api#353; these types are the Worker's own and not in
 * `@cultpodcasts/contracts`). `curate` only, which supervised curators hold too.
 */
@Injectable({ providedIn: 'root' })
export class SignedOutQueueService {
  private readonly http = inject(HttpClient);

  private context(): HttpContext {
    return new HttpContext().set(AUTH_SCOPE, 'curate');
  }

  /** Query: newest first; `before` pages to lower ids. */
  list(before?: number) {
    const url = new URL('/signed-out-submissions', environment.api);
    if (before !== undefined) {
      url.searchParams.set('before', String(before));
    }
    return this.http.get<SignedOutSubmissionList>(url.toString(), { context: this.context() });
  }

  /** Query (a POST, as it costs lookups): what the row's link is. Writes nothing. */
  preview(id: number) {
    const url = new URL(`/signed-out-submissions/${id}/promote/preview`, environment.api);
    return this.http.post<SignedOutPromotePreview>(url.toString(), null, { context: this.context() });
  }

  /** Command: hides the row from the queue (the row is kept); empty 202. */
  dismiss(id: number) {
    const url = new URL(`/signed-out-submissions/${id}/dismiss`, environment.api);
    return this.http.post<null>(url.toString(), null, { context: this.context(), observe: 'response' });
  }

  /** Command: stages the row's URL; answers with the outcome, never the staged item. */
  promote(id: number) {
    const url = new URL(`/signed-out-submissions/${id}/promote`, environment.api);
    return this.http.post<SignedOutPromoteOutcome>(url.toString(), null, {
      context: this.context(),
      observe: 'response'
    });
  }
}
