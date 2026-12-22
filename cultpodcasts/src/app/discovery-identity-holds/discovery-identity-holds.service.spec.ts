import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { environment } from '../../environments/environment';
import { AuthServiceWrapper } from '../auth-service-wrapper.class';
import { authInterceptor } from '../auth.interceptor';
import { DiscoveryIdentityHoldsService } from './discovery-identity-holds.service';

const base = (path: string) => new URL(path, environment.api).toString();
const holdId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const podcastId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

describe('DiscoveryIdentityHoldsService', () => {
  let service: DiscoveryIdentityHoldsService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        { provide: AuthServiceWrapper, useValue: { authService: { getAccessTokenSilently: () => of('test-token') } } }
      ]
    });
    service = TestBed.inject(DiscoveryIdentityHoldsService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('GETs the holds with a curate bearer and publishes the count for the Discovery menu badge', () => {
    service.list().subscribe();
    const req = http.expectOne(base('/discovery-curation/holds'));
    expect(req.request.method).toBe('GET');
    expect(req.request.headers.get('Authorization')).toBe('Bearer test-token');
    req.flush({ count: 3, holds: [] });
    expect(service.count()).toBe(3);
  });

  it('POSTs the chosen podcast id to resolve and treats the empty 202 as an acknowledgement', () => {
    let status = 0;
    service.resolve(holdId, podcastId).subscribe((r) => (status = r.status));
    const req = http.expectOne(base(`/discovery-curation/holds/${holdId}/resolve`));
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ podcastId });
    req.flush(null, { status: 202, statusText: 'Accepted' });
    expect(status).toBe(202);
  });

  it('POSTs dismiss without a body', () => {
    service.dismiss(holdId).subscribe();
    const req = http.expectOne(base(`/discovery-curation/holds/${holdId}/dismiss`));
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toBeNull();
    req.flush(null, { status: 202, statusText: 'Accepted' });
  });
});
