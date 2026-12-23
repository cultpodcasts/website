import type { ContentKindDto } from '@cultpodcasts/contracts';
import type { XPostOrderEntry } from './x-post-order.service';

/** Server cap (RPP #1990): the largest daily X cap. */
export const X_POST_ORDER_LIMIT = 100;

export const X_POST_KINDS: readonly ContentKindDto[] = ['Episode', 'TvShowEpisode', 'Film', 'NewsReport'];

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isGuid(value: string): boolean {
  return GUID.test(value.trim());
}

/** The reason an entry cannot be added, or null. The id is an episode / catalogue playable id. */
export function xPostOrderAddBlocked(id: string, kind: ContentKindDto, existing: readonly XPostOrderEntry[]): string | null {
  const trimmed = id.trim();
  if (!trimmed) {
    return 'Enter the id of an episode to add.';
  }
  if (!isGuid(trimmed)) {
    return 'An id is a GUID, for example 3f2504e0-4f89-41d3-9a0c-0305e82c3301.';
  }
  if (existing.some(e => e.id.toLowerCase() === trimmed.toLowerCase())) {
    return 'That id is already in the order.';
  }
  if (existing.length >= X_POST_ORDER_LIMIT) {
    return `The order is full (${X_POST_ORDER_LIMIT} items): remove one before adding another.`;
  }
  if (!X_POST_KINDS.includes(kind)) {
    return 'Choose a kind.';
  }
  return null;
}

/** Moves the item at `from` to `to` (clamped); returns a new array, the input is untouched. */
export function moveEntry<T>(items: readonly T[], from: number, to: number): T[] {
  const next = [...items];
  if (from < 0 || from >= next.length) {
    return next;
  }
  const target = Math.max(0, Math.min(next.length - 1, to));
  const [item] = next.splice(from, 1);
  next.splice(target, 0, item);
  return next;
}

export function sameOrder(a: readonly XPostOrderEntry[], b: readonly XPostOrderEntry[]): boolean {
  return a.length === b.length && a.every((e, i) => e.id.toLowerCase() === b[i].id.toLowerCase() && e.kind === b[i].kind);
}

/** The first id the server named as rejected (`Item '<id>' is not eligible…` / `…is a X, not a Y.`), else null. */
export function rejectedIdFromMessage(message: string | null | undefined): string | null {
  const match = /Item '([0-9a-f-]{36})'/i.exec(message ?? '');
  return match ? match[1].toLowerCase() : null;
}

/** Message for a failed call; status 0 is a network failure. A 400 passes the server's own message through. */
export function xPostOrderErrorMessage(status: number, action: 'load' | 'save', serverMessage?: string | null): string {
  if (status === 400) {
    return serverMessage
      ? `The server rejected the order: ${serverMessage} Nothing was saved.`
      : 'The server rejected the order. Nothing was saved.';
  }
  if (status === 401 || status === 403) {
    return 'The X posting order needs the admin permission.';
  }
  return action === 'load' ? 'The X posting order could not be loaded.' : 'The X posting order could not be saved.';
}
