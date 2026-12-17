import type { StagedSubmissionDto } from '@cultpodcasts/contracts';
import { HttpClient, HttpContext } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { environment } from '../environments/environment';
import { AUTH_SCOPE } from './auth.interceptor';
import type { StagedCommitOutcome, StagedCommitRequest } from './staged-submission.interface';

/**
 * Curator calls on a staged submission (Worker `/staged-submissions/*`, RPP #1211). A query returns the read model;
 * a command returns an acknowledgement or a command outcome and never the item, so the dialog GETs again after one
 * (CQRS). Every route answers 404 while the server flag `submitStaging:Enabled` is off.
 */
@Injectable({ providedIn: 'root' })
export class StagedSubmissionService {
  private readonly http = inject(HttpClient);

  private curateContext(): HttpContext {
    return new HttpContext().set(AUTH_SCOPE, 'curate');
  }

  private url(id: string, action?: string): string {
    const path = `/staged-submissions/${encodeURIComponent(id)}${action ? `/${action}` : ''}`;
    return new URL(path, environment.api).toString();
  }

  /** The item with its ETag (the body's `etag`, which every write sends back as `If-Match`). */
  get(id: string) {
    return this.http.get<StagedSubmissionDto>(this.url(id), { context: this.curateContext() });
  }

  /** Command: 202 with the commit outcome (`Committed`, `AlreadyCommitted`, `AwaitingSupervisorReview`). */
  commit(id: string, etag: string, request: StagedCommitRequest) {
    return this.http.post<StagedCommitOutcome>(this.url(id, 'commit'), request, {
      context: this.curateContext(),
      headers: { 'If-Match': etag },
      observe: 'response'
    });
  }

  /** Command: an empty 202. The reason is required. */
  discard(id: string, reason: string) {
    return this.http.post<null>(this.url(id, 'discard'), { reason }, {
      context: this.curateContext(),
      observe: 'response'
    });
  }
}
