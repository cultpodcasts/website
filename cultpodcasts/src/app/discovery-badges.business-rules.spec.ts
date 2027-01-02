import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { environment } from '../environments/environment';
import { AUTH_SCOPE } from './auth.interceptor';
import { DiscoveryBadges, DiscoveryBadgesService } from './discovery-badges.service';
import { DiscoveryIdentityHoldsService } from './discovery-identity-holds/discovery-identity-holds.service';
import { DiscoverySubmissionsService } from './discovery-supervision/discovery-submissions.service';

describe('Toolbar Discovery badges are read from the edge (#919)', () => {
  const badgesUrl = new URL('/discovery-badges', environment.api).toString();
  let service: DiscoveryBadgesService;
  let http: HttpTestingController;
  let submissions: DiscoverySubmissionsService;
  let holds: DiscoveryIdentityHoldsService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), provideHttpClient(), provideHttpClientTesting()]
    });
    service = TestBed.inject(DiscoveryBadgesService);
    http = TestBed.inject(HttpTestingController);
    submissions = TestBed.inject(DiscoverySubmissionsService);
    holds = TestBed.inject(DiscoveryIdentityHoldsService);
  });

  afterEach(() => http.verify());

  async function read(body: DiscoveryBadges): Promise<void> {
    const done = firstValueFrom(service.refresh());
    const request = http.expectOne(badgesUrl);
    expect(request.request.method).toBe('GET');
    expect(request.request.context.get(AUTH_SCOPE)).toBe('curate curate:supervised supervise admin');
    request.flush(body);
    await done;
  }

  const counts = () => [submissions.pendingCount(), holds.count()];

  it('shows both counts from the one read', async () => {
    await read({ pendingSubmissions: 3, openHolds: 2 });

    expect(counts()).toEqual([3, 2]);
  });

  it('clears a badge when its count is zero', async () => {
    await read({ pendingSubmissions: 3, openHolds: 2 });
    await read({ pendingSubmissions: 0, openHolds: 0 });

    expect(counts()).toEqual([0, 0]);
  });

  it('keeps the last count when one is unknown or left out', async () => {
    await read({ pendingSubmissions: 3, openHolds: 2 });
    await read({ pendingSubmissions: null });

    expect(counts()).toEqual([3, 2]);
  });

  it('keeps the last counts when the read fails', async () => {
    await read({ pendingSubmissions: 3, openHolds: 2 });
    const failed = firstValueFrom(service.refresh());
    http.expectOne(badgesUrl).flush('', { status: 500, statusText: 'x' });

    await expect(failed).rejects.toBeInstanceOf(HttpErrorResponse);
    expect(counts()).toEqual([3, 2]);
  });
});
