import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { environment } from '../environments/environment';
import { AUTH_SCOPE } from './auth.interceptor';
import { StagedSubmissionService } from './staged-submission.service';
import { stagedIds } from './submit-url-contract';

describe('StagedSubmissionService (pending page calls)', () => {
  let service: StagedSubmissionService;
  let http: HttpTestingController;
  const at = (path: string) => new URL(path, environment.api).toString();

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), provideHttpClient(), provideHttpClientTesting()]
    });
    service = TestBed.inject(StagedSubmissionService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('lists with a GET that asks for every read scope (a Submitter, a curator or a supervised curator)', () => {
    service.list().subscribe();
    const req = http.expectOne(at('/staged-submissions'));
    expect(req.request.method).toBe('GET');
    expect(req.request.context.get(AUTH_SCOPE)).toBe('curate curate:supervised submit');
    req.flush([]);
  });

  it('narrows the list by state in the query string', () => {
    service.list('Staged').subscribe();
    const req = http.expectOne(at('/staged-submissions?state=Staged'));
    expect(req.request.method).toBe('GET');
    req.flush([]);
  });

  it('discards without a body reason when none is given', () => {
    service.discard(stagedIds.stagedId, '').subscribe();
    const req = http.expectOne(at(`/staged-submissions/${stagedIds.stagedId}/discard`));
    expect(req.request.body).toEqual({});
    req.flush(null, { status: 202, statusText: 'Accepted' });
  });

  it('discards with the reason, asking for the Submitter scope too (a Submitter discards their own item)', () => {
    service.discard(stagedIds.stagedId, 'Not a cult').subscribe();
    const req = http.expectOne(at(`/staged-submissions/${stagedIds.stagedId}/discard`));
    expect(req.request.body).toEqual({ reason: 'Not a cult' });
    expect(req.request.context.get(AUTH_SCOPE)).toContain('submit');
    req.flush(null, { status: 202, statusText: 'Accepted' });
  });

  it('commits asking for the supervise scopes too, so a supervisor can add a supervised Discovery pick (#953)', () => {
    service.commit(stagedIds.stagedId, '"etag-9"', { kind: 'Film' }).subscribe();
    const req = http.expectOne(at(`/staged-submissions/${stagedIds.stagedId}/commit`));
    expect(req.request.context.get(AUTH_SCOPE)).toBe('curate supervise admin');
    req.flush({ outcome: 'Committed', parentCreated: false }, { status: 202, statusText: 'Accepted' });
  });

  it('approves with the item ETag as If-Match, under the supervise scopes, and no body', () => {
    service.approve(stagedIds.stagedId, '"etag-9"').subscribe();
    const req = http.expectOne(at(`/staged-submissions/${stagedIds.stagedId}/approve`));
    expect(req.request.method).toBe('POST');
    expect(req.request.headers.get('If-Match')).toBe('"etag-9"');
    expect(req.request.context.get(AUTH_SCOPE)).toBe('supervise admin');
    expect(req.request.body).toBeNull();
    req.flush({ outcome: 'Committed', parentCreated: false }, { status: 202, statusText: 'Accepted' });
  });

  it('returns with the reason and the ETag as If-Match', () => {
    service.returnToSubmitter(stagedIds.stagedId, '"etag-9"', 'Wrong show').subscribe();
    const req = http.expectOne(at(`/staged-submissions/${stagedIds.stagedId}/return`));
    expect(req.request.body).toEqual({ reason: 'Wrong show' });
    expect(req.request.headers.get('If-Match')).toBe('"etag-9"');
    expect(req.request.context.get(AUTH_SCOPE)).toBe('supervise admin');
    req.flush({ outcome: 'Returned', parentCreated: false }, { status: 202, statusText: 'Accepted' });
  });

  it('adds all high-confidence with a body-less POST under the curate scope only (curate:supervised is a 403)', () => {
    service.commitHighConfidence().subscribe();
    const req = http.expectOne(at('/staged-submissions/commit-high-confidence'));
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toBeNull();
    expect(req.request.context.get(AUTH_SCOPE)).toBe('curate');
    req.flush([]);
  });
});
