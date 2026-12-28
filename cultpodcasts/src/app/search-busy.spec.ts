import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse, HttpHeaders, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ODataService } from './odata.service';
import { isSearchBusy, searchBusyDelayMs } from './search-busy';
import { SearchRequest } from './search-request.interface';

const url = 'https://api.example/search';
const request = { search: 'a long title search' } as SearchRequest;

function busy(headers?: Record<string, string>): HttpErrorResponse {
  return new HttpErrorResponse({ status: 503, headers: new HttpHeaders(headers ?? {}) });
}

describe('search busy reply (#904)', () => {
  let odata: ODataService;
  let http: HttpTestingController;

  beforeEach(() => {
    vi.useFakeTimers();
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), provideHttpClient(), provideHttpClientTesting()],
    });
    odata = TestBed.inject(ODataService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
    vi.useRealTimers();
  });

  it('is a 503 and nothing else', () => {
    expect(isSearchBusy(busy())).toBe(true);
    for (const status of [0, 400, 429, 500, 502, 504]) {
      expect(isSearchBusy(new HttpErrorResponse({ status }))).toBe(false);
    }
    expect(isSearchBusy(new Error('x'))).toBe(false);
  });

  it('waits the Retry-After it can read, within limits, else three seconds', () => {
    expect(searchBusyDelayMs(busy())).toBe(3000);
    expect(searchBusyDelayMs(busy({ 'retry-after': '5' }))).toBe(5000);
    expect(searchBusyDelayMs(busy({ 'retry-after': '600' }))).toBe(10000);
    expect(searchBusyDelayMs(busy({ 'retry-after': 'soon' }))).toBe(3000);
    expect(searchBusyDelayMs(busy({ 'retry-after': '0' }))).toBe(3000);
  });

  for (const method of ['getEntities', 'getEntitiesWithFacets'] as const) {
    it(`${method} sends a busy search once more, after a wait`, async () => {
      const next = vi.fn();
      const error = vi.fn();
      odata[method](url, request).subscribe({ next, error });
      http.expectOne(url).flush({}, { status: 503, statusText: 'Busy' });
      await vi.advanceTimersByTimeAsync(2999);
      http.expectNone(url);
      await vi.advanceTimersByTimeAsync(1);
      http.expectOne(url).flush({ value: [] });
      expect(next).toHaveBeenCalledTimes(1);
      expect(error).not.toHaveBeenCalled();
    });
  }

  it('gives up after one retry', async () => {
    const error = vi.fn();
    odata.getEntities(url, request).subscribe({ error });
    http.expectOne(url).flush({}, { status: 503, statusText: 'Busy' });
    await vi.advanceTimersByTimeAsync(3000);
    http.expectOne(url).flush({}, { status: 503, statusText: 'Busy' });
    await vi.advanceTimersByTimeAsync(60000);
    http.expectNone(url);
    expect(error).toHaveBeenCalledTimes(1);
  });

  it('does not retry any other failure', async () => {
    const error = vi.fn();
    odata.getEntities(url, request).subscribe({ error });
    http.expectOne(url).flush({}, { status: 502, statusText: 'Bad Gateway' });
    await vi.advanceTimersByTimeAsync(60000);
    expect(error).toHaveBeenCalledTimes(1);
  });

  it('sends no retry once the search has been dropped', async () => {
    const subscription = odata.getEntities(url, request).subscribe();
    http.expectOne(url).flush({}, { status: 503, statusText: 'Busy' });
    subscription.unsubscribe();
    await vi.advanceTimersByTimeAsync(60000);
    http.expectNone(url);
  });
});
