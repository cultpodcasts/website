import type {
  StagedSubmissionCommitOutcomeDto,
  StagedSubmissionCommitRequest,
  StagedSubmissionDto
} from '@cultpodcasts/contracts';
import { HttpClient, HttpContext } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { environment } from '../environments/environment';
import { AUTH_SCOPE } from './auth.interceptor';
import {
  STAGED_APPROVE_SCOPE,
  STAGED_BULK_SCOPE,
  STAGED_COMMIT_SCOPE,
  STAGED_DISCARD_SCOPE,
  STAGED_READ_SCOPE
} from './pending-submissions.util';
import type {
  StagedBulkItemOutcome,
  StagedItemWithChoices,
  StagedListItem,
  StagedSubmissionChoices,
  StagedSupervisorOutcome
} from './staged-submission.interface';

/**
 * Calls on a staged submission (Worker `/staged-submissions/*`, RPP #1211). A query returns the read model;
 * a command returns an acknowledgement or a command outcome and never the item, so callers GET again after one
 * (CQRS). Every route answers 404 while the server flag `submitStaging:Enabled` is off.
 */
@Injectable({ providedIn: 'root' })
export class StagedSubmissionService {
  private readonly http = inject(HttpClient);

  private context(scope: string): HttpContext {
    return new HttpContext().set(AUTH_SCOPE, scope);
  }

  private url(id: string, action?: string): string {
    const path = `/staged-submissions/${encodeURIComponent(id)}${action ? `/${action}` : ''}`;
    return new URL(path, environment.api).toString();
  }

  /** The item with its ETag (the body's `etag`, which every write sends back as `If-Match`). */
  get(id: string) {
    return this.http.get<StagedItemWithChoices>(this.url(id), { context: this.context('curate') });
  }

  /**
   * Query: the caller's items. The server decides the view from the token: a Submitter's list is always their own,
   * a curator's is every item. `state` narrows it (an unknown state is a 400). Items omit `scraped.description`.
   */
  list(state?: string) {
    const url = new URL('/staged-submissions', environment.api);
    if (state) {
      url.searchParams.set('state', state);
    }
    return this.http.get<StagedListItem[]>(url.toString(), { context: this.context(STAGED_READ_SCOPE) });
  }

  /**
   * Command: replaces the curator's saved choices (`{}` clears them). A 202 acknowledgement, so GET the item again for
   * them and for its new ETag.
   */
  setChoices(id: string, etag: string, choices: StagedSubmissionChoices) {
    return this.http.put<null>(this.url(id, 'choices'), choices, {
      context: this.context('curate'),
      headers: { 'If-Match': etag },
      observe: 'response'
    });
  }

  /** Command: 202 with the commit outcome (`Committed`, `AlreadyCommitted`, `AwaitingSupervisorReview`). */
  commit(id: string, etag: string, request: StagedSubmissionCommitRequest) {
    return this.http.post<StagedSubmissionCommitOutcomeDto>(this.url(id, 'commit'), request, {
      context: this.context(STAGED_COMMIT_SCOPE),
      headers: { 'If-Match': etag },
      observe: 'response'
    });
  }

  /**
   * Command: an empty 202. The reason is required. A Submitter discards only their own item (another subject's is a
   * 404), so the call asks for every scope the caller may hold.
   */
  /** The reason is optional: a blank one is not sent. */
  discard(id: string, reason: string) {
    return this.http.post<null>(this.url(id, 'discard'), reason ? { reason } : {}, {
      context: this.context(STAGED_DISCARD_SCOPE),
      observe: 'response'
    });
  }

  /** Supervisor command: runs the normal commit with the stored decision. Needs the item's ETag as `If-Match`. */
  approve(id: string, etag: string) {
    return this.http.post<StagedSupervisorOutcome>(this.url(id, 'approve'), null, {
      context: this.context(STAGED_APPROVE_SCOPE),
      headers: { 'If-Match': etag },
      observe: 'response'
    });
  }

  /** Supervisor command: back to Staged with a reason (required). Needs the item's ETag as `If-Match`. */
  returnToSubmitter(id: string, etag: string, reason: string) {
    return this.http.post<StagedSupervisorOutcome>(this.url(id, 'return'), { reason }, {
      context: this.context(STAGED_APPROVE_SCOPE),
      headers: { 'If-Match': etag },
      observe: 'response'
    });
  }

  /**
   * "Add all high-confidence" (full curators only): commits every staged Discovery item with a High-confidence guess
   * and a settled kind and parent. A command: 200 with one outcome per item, never the items.
   */
  commitHighConfidence() {
    return this.http.post<StagedBulkItemOutcome[]>(this.url('commit-high-confidence'), null, {
      context: this.context(STAGED_BULK_SCOPE),
      observe: 'response'
    });
  }
}
