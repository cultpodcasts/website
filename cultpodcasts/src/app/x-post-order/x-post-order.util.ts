import type { XPostOrderItemRequest, XPostQueueItemDto } from '@cultpodcasts/contracts';
import {
  cataloguePlayableLink, filmPageCommands, podcastEpisodePageCommands, tvShowEpisodePageCommands
} from '../catalogue-links';
import { isWithinHeroWeek } from '../hero-slides';
import { appleUrl, bbcIplayerUrl, bbcSoundsUrl, internetArchiveUrl, spotifyUrl, youtubeUrl } from '../search-result-links';
import type { SearchResult } from '../search-result.interface';
import { collectEpisodeServices } from '../service-catalog';

/** Server cap (RPP #1990): the largest daily X cap. */
export const X_POST_ORDER_LIMIT = 100;

const isHero = (item: XPostQueueItemDto) => item.reason === 'Hero';

/**
 * The order posting follows (RPP #2032): heroes first whatever their saved position, then saved items in saved order,
 * then the rest in the queue's own order (newest first). Saved ids that are not in the queue are skipped.
 */
export function postingOrder(queue: readonly XPostQueueItemDto[], savedIds: readonly string[]): XPostQueueItemDto[] {
  const rank = new Map(savedIds.map((id, index) => [id.toLowerCase(), index]));
  const rankOf = (item: XPostQueueItemDto) => rank.get(item.id.toLowerCase()) ?? savedIds.length;
  // sort is stable, so equal keys keep the queue's order.
  return [...queue].sort((a, b) => Number(isHero(b)) - Number(isHero(a)) || rankOf(a) - rankOf(b));
}

/** The positions an item may move between: heroes stay above everything else, so each group reorders within itself. */
export function moveBounds(items: readonly XPostQueueItemDto[], index: number): { first: number; last: number } {
  const heroes = items.filter(isHero).length;
  return index < heroes ? { first: 0, last: heroes - 1 } : { first: heroes, last: items.length - 1 };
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

/**
 * The draft as a saved order will read it back (website #847): its first `limit` items in draft order, the rest where the
 * default order (`queue`) puts them. So the page never shows an arrangement that a reload would lose.
 */
export function rearranged(queue: readonly XPostQueueItemDto[], draft: readonly XPostQueueItemDto[], limit: number): XPostQueueItemDto[] {
  const listed = new Set(draft.map(i => i.id.toLowerCase()));
  return postingOrder(queue.filter(i => listed.has(i.id.toLowerCase())), draft.slice(0, limit).map(i => i.id));
}

export function sameOrder(a: readonly XPostOrderItemRequest[], b: readonly XPostOrderItemRequest[]): boolean {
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

/** The homepage only shows heroes from the past week, so only those (and current heroes) get the hero button. */
export function canToggleHero(item: XPostQueueItemDto, now: Date = new Date()): boolean {
  return isHero(item) || isWithinHeroWeek(item.release, now);
}

/**
 * The item's own page. The search document names it best; without one the queue's own title and parent serve, except
 * for a news report, whose parent name may be its show rather than the organisation the address needs.
 */
export function queueItemPage(item: XPostQueueItemDto, hit: SearchResult | undefined): string[] | null {
  if (hit) {
    return cataloguePlayableLink({ ...hit, contentKind: item.kind === 'Episode' ? hit.contentKind : item.kind });
  }
  switch (item.kind) {
    case 'Film':
      return filmPageCommands(item.title, item.id);
    case 'TvShowEpisode':
      return tvShowEpisodePageCommands(item.parentName, item.id);
    case 'NewsReport':
      return null;
    default:
      return podcastEpisodePageCommands(item.parentName, item.id);
  }
}

/** The watch and listen links of a search document. */
export function hitServices(hit: SearchResult) {
  return collectEpisodeServices({
    youtube: youtubeUrl(hit),
    spotify: spotifyUrl(hit),
    apple: appleUrl(hit),
    bbc: bbcIplayerUrl(hit) ?? bbcSoundsUrl(hit),
    internetArchive: internetArchiveUrl(hit),
    svc: hit.svc,
    services: hit.services
  });
}
