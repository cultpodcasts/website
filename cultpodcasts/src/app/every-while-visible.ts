import { distinctUntilChanged, EMPTY, fromEvent, map, Observable, startWith, switchMap, timer } from 'rxjs';

/**
 * Ticks for a repeating background check: at once while the tab is visible, then every `periodMs`.
 * Nothing ticks while the tab is hidden; becoming visible again ticks straight away (website#918).
 */
export function everyWhileVisible(document: Document, periodMs: number): Observable<number> {
  return fromEvent(document, 'visibilitychange').pipe(
    startWith(null),
    map(() => document.visibilityState !== 'hidden'),
    distinctUntilChanged(),
    switchMap(visible => visible ? timer(0, periodMs) : EMPTY)
  );
}
