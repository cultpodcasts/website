/**
 * Docked search width: keep the centred 640px pin when it fits between the
 * logo and the toolbar actions; otherwise shrink into that measured gap so
 * Search cannot overlap + / profile / the overflow menu.
 */

/** Wide docked / dropped search pin (px). Matches app.component.sass. */
export const CHROME_SEARCH_PIN_WIDTH_PX = 640;

/**
 * Min viewport width at which the centred 640px pin and 48px toolbar icons
 * always fit beside signed-in + / profile. Matches `min-width: 920px` in
 * app.component.sass and toolbar.component.sass. Below this, CSS docks
 * compact from the first paint; JS only refines left/width.
 */
export const CHROME_WIDE_PIN_MIN_WIDTH_PX = 920;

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
 * True when CSS docks search into the logo↔actions gap: every viewport below
 * CHROME_WIDE_PIN_MIN_WIDTH_PX, and narrow chrome. The mode is decided by
 * viewport (same breakpoint as the Sass media query), not the measured gap.
 */
export function shouldFillHeaderSearchGap(options: {
  gap?: Pick<ChromeSearchGap, 'left' | 'width'>;
  viewportWidth: number;
  remPx?: number;
  narrowChrome?: boolean;
}): boolean {
  if (options.narrowChrome) {
    return true;
  }
  return options.viewportWidth < CHROME_WIDE_PIN_MIN_WIDTH_PX;
}
