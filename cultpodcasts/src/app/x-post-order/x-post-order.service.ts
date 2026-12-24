import { HttpClient, HttpContext } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { ContentKindDto } from '@cultpodcasts/contracts';
import { environment } from '../../environments/environment';
import { AUTH_SCOPE } from '../auth.interceptor';

/**
 * Local copies of the RPP #1998 / #1990 DTOs (`XPostOrderResponse`, `XPostOrderUpdateRequest`): the installed
 * `@cultpodcasts/contracts` (0.3.7) does not carry them yet. Replace with the contracts import once they ship.
 */
export interface XPostOrderItem {
  id: string;
  kind: ContentKindDto;
  rank: number;
}

export interface XPostOrderResponse {
  items: XPostOrderItem[];
  updatedUtc?: string | null;
}

export interface XPostOrderEntry {
  id: string;
  kind: ContentKindDto;
}

export interface XPostOrderUpdateRequest {
  items: XPostOrderEntry[];
}

/** One eligible item of `GET x-post-queue` (RPP #2035), in default order: heroes first, then newest release. */
export interface XPostQueueItem {
  id: string;
  kind: ContentKindDto;
  title: string;
  parentName: string;
  release: string;
  reason: 'Hero' | 'Release';
  /** A forecast for the default order only. */
  fitsTodaysBudget: boolean;
}

export interface XPostQueueResponse {
  items: XPostQueueItem[];
}

/**
 * Admin calls on the curator's X posting order (`x-post-order`, RPP #1990). The query returns the stored order; the
 * PUT command answers an empty 202 (or 400 `{ error }`), after which callers GET again (CQRS). The Worker proxy is
 * cultpodcasts/Api#432: until it ships these calls are only exercised against fixtures.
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
  put(items: XPostOrderEntry[]) {
    const body: XPostOrderUpdateRequest = { items: items.map(i => ({ id: i.id, kind: i.kind })) };
    return this.http.put<null>(this.url(), body, { context: this.context(), observe: 'response' });
  }
}
