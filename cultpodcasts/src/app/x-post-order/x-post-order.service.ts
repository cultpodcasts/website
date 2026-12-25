import { HttpClient, HttpContext } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type {
  XPostOrderItemRequest, XPostOrderResponse, XPostOrderUpdateRequest, XPostQueueResponse
} from '@cultpodcasts/contracts';
import { environment } from '../../environments/environment';
import { AUTH_SCOPE } from '../auth.interceptor';

/**
 * Admin calls on the curator's X posting order (`x-post-order`, RPP #1990). The query returns the stored order; the
 * PUT command answers an empty 202 (or 400 `{ error }`), after which callers GET again (CQRS).
 */
@Injectable({ providedIn: 'root' })
export class XPostOrderService {
  private readonly http = inject(HttpClient);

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

  /** Command: replaces the whole order; empty 202. An empty list clears it. */
  put(items: XPostOrderItemRequest[]) {
    const body: XPostOrderUpdateRequest = { items: items.map(i => ({ id: i.id, kind: i.kind })) };
    return this.http.put<null>(this.url(), body, { context: this.context(), observe: 'response' });
  }
}
