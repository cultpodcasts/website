import { HttpErrorResponse } from '@angular/common/http';
import { WritableSignal } from '@angular/core';
import { MonoTypeOperatorFunction, retry, throwError, timer } from 'rxjs';

/**
 * #904: search answers 503 when a long search waited out its turn (Api #525). The api Worker answers its own
 * D1 failures with 502 or 504, so on `/search` a 503 means "busy, try again".
 */
export const SEARCH_BUSY_MESSAGE = 'Search is busy right now';

/** The search Worker's own `Retry-After`; the browser cannot read it unless the api Worker exposes it. */
const DEFAULT_DELAY_MS = 3000;
const MAX_DELAY_MS = 10000;

export function isSearchBusy(error: unknown): boolean {
  return error instanceof HttpErrorResponse && error.status === 503;
}

export function searchBusyDelayMs(error: HttpErrorResponse): number {
  const seconds = Number(error.headers.get('retry-after'));
  return seconds > 0 ? Math.min(seconds * 1000, MAX_DELAY_MS) : DEFAULT_DELAY_MS;
}

/** One automatic retry of a busy reply; every other failure passes straight through. */
export function retrySearchOnceWhenBusy<T>(): MonoTypeOperatorFunction<T> {
  return retry<T>({
    count: 1,
    delay: (error: unknown) =>
      isSearchBusy(error) ? timer(searchBusyDelayMs(error as HttpErrorResponse)) : throwError(() => error),
  });
}

/** A search still busy after its retry: `more` says it was the next page, `retry` sends it again. */
export interface SearchBusyHold {
  more: boolean;
  retry: () => void;
}

/**
 * Stops a page's spinners for a search that is still busy. "Try again" brings back the spinner that was showing
 * (first page or the next one) and sends the same request.
 */
export function holdBusySearch(
  loading: WritableSignal<boolean>,
  more: WritableSignal<boolean>,
  rerun: () => void
): SearchBusyHold {
  const wasMore = more();
  loading.set(false);
  more.set(false);
  return {
    more: wasMore,
    retry: () => {
      (wasMore ? more : loading).set(true);
      rerun();
    },
  };
}
