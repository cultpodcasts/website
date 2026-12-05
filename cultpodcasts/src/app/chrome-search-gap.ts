/**
 * Docked search width: keep the centred 640px pin when it fits between the
 * logo and the toolbar actions; otherwise shrink into that measured gap so
 * Search cannot overlap + / profile / the overflow menu.
 */

/** Wide docked / dropped search pin (px). Matches app.component.sass. */
export const CHROME_SEARCH_PIN_WIDTH_PX = 640;

/** Gap between the logo (or menu) anchor and the search box. */
export const CHROME_SEARCH_DOCK_INLINE_GAP_PX = 12;

/**
 * CSS pin used by `.chrome-stuck .chrome-search` when not gap-filling:
 * `width: min(640px, 100% - 2.5rem)` and `max-width: min(640px, 100vw - 11rem)`.
 * For a full-viewport fixed element, 100% is the viewport width.
 */
export function chromeSearchPinWidth(viewportWidth: number, remPx = 16): number {
  return Math.min(
    CHROME_SEARCH_PIN_WIDTH_PX,
    viewportWidth - 2.5 * remPx,
    viewportWidth - 11 * remPx
  );
}

export interface ChromeSearchGapAnchors {
  siteRight: number;
  endLeft: number;
  viewportWidth: number;
  barHeight: number;
  searchHeight: number;
  inset?: number;
}

export interface ChromeSearchGap {
  left: number;
  width: number;
  top: number;
}

/** Logo↔actions gap the docked field should occupy. */
export function chromeSearchGapFromAnchors(anchors: ChromeSearchGapAnchors): ChromeSearchGap {
  const inset = anchors.inset ?? CHROME_SEARCH_DOCK_INLINE_GAP_PX;
  const left = Math.max(inset, Math.round(anchors.siteRight + inset));
  const right = Math.min(
    anchors.viewportWidth - inset,
    Math.round(anchors.endLeft - inset)
  );
  const width = Math.max(120, right - left);
  const searchHeight = Math.min(anchors.searchHeight, anchors.barHeight - 8);
  const top = Math.max(0, (anchors.barHeight - searchHeight) / 2);
  return { left, width, top };
}

/**
 * True when the centred CSS pin would overflow the logo↔actions gap (so Search
 * would collide with + / avatar / the overflow menu). Narrow chrome always
 * fills the gap as well (homepage search stays in the header row).
 */
export function shouldFillHeaderSearchGap(options: {
  gap: Pick<ChromeSearchGap, 'left' | 'width'>;
  viewportWidth: number;
  remPx?: number;
  narrowChrome?: boolean;
}): boolean {
  if (options.narrowChrome) {
    return true;
  }
  const pin = chromeSearchPinWidth(options.viewportWidth, options.remPx ?? 16);
  const fieldLeft = (options.viewportWidth - pin) / 2;
  const fieldRight = fieldLeft + pin;
  const gapRight = options.gap.left + options.gap.width;
  return fieldLeft < options.gap.left || fieldRight > gapRight;
}
