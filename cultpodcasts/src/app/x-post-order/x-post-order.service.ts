import { HttpClient, HttpContext } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import type {
  XPostOrderItemRequest, XPostOrderResponse, XPostOrderUpdateRequest, XPostQueueResponse
} from '@cultpodcasts/contracts';
import { environment } from '../../environments/environment';
import { AUTH_SCOPE } from '../auth.interceptor';
import { ODataService } from '../odata.service';
import { escapedOData, normalizePlayableHit } from '../playable-search-hit';
import type { SearchResult } from '../search-result.interface';

const SEARCH_BATCH = 100;

/**
 * Admin calls on the curator's X posting order (`x-post-order`, RPP #1990). The query returns the stored order; the
 * PUT command answers an empty 202 (or 400 `{ error }`), after which callers GET again (CQRS).
 */
@Injectable({ providedIn: 'root' })
export class XPostOrderService {
  private readonly http = inject(HttpClient);
  private readonly odata = inject(ODataService);

  private context(): HttpContext {
    return new HttpContext().set(AUTH_SCOPE, 'admin');
  }

  private url(): string {
    return new URL('/x-post-order', environment.api).toString();
  }

  /** Query: what is eligible for an X post now, in default order (Worker route Api#447). */
  getQueue() {
    return this.http.get<XPostQueueResponse>(new URL('/x-post-queue', environment.api).toString(),
      { context: this.context() });
  }

  /** Query: the stored order (may hold stale entries). */
  get() {
    return this.http.get<XPostOrderResponse>(this.url(), { context: this.context() });
  }

  /**
   * Query: the public search documents of these items (RPP #2201), for picture, page link and details. An item the
   * index does not hold is simply absent.
   */
  async details(ids: readonly string[]): Promise<SearchResult[]> {
    const url = new URL('/search', environment.api).toString();
    const found: SearchResult[] = [];
    for (let start = 0; start < ids.length; start += SEARCH_BATCH) {
      const batch = ids.slice(start, start + SEARCH_BATCH);
      const result = await firstValueFrom(this.odata.getEntities<SearchResult>(url, {
        search: '',
        filter: `search.in(id, '${escapedOData(batch.join(','))}', ',')`,
        searchMode: 'any',
        queryType: 'simple',
        count: false,
        skip: 0,
        top: batch.length,
        facets: [],
        orderby: 'release desc'
      }));
      found.push(...(result.entities ?? []).map(normalizePlayableHit));
    }
    return found;
  }

  /** Command: replaces the whole order; empty 202. An empty list clears it. */
  put(items: XPostOrderItemRequest[]) {
    const body: XPostOrderUpdateRequest = { items: items.map(i => ({ id: i.id, kind: i.kind })) };
    return this.http.put<null>(this.url(), body, { context: this.context(), observe: 'response' });
  }
}
