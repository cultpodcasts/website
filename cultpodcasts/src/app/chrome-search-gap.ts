/**
 * Docked search width: below 920px shrink into the logo↔actions gap so Search
 * cannot overlap + / profile / the overflow menu. At 920px and up, CSS keeps
 * the centred 640px pin.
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

/** Docked search/control height below the 920px pin. Matches --nflx-search-h in compact dock CSS. */
export const CHROME_COMPACT_SEARCH_HEIGHT_PX = 40;

export interface ChromeSearchGapAnchors {
  siteRight: number;
  endLeft: number;
  viewportWidth: number;
  barHeight: number;
  searchHeight: number;
  inset?: number;
  /** Viewport-relative top of the end control (+ / profile / menu). */
  endTop?: number;
  endHeight?: number;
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
  // Centre on the end control (icons), not the bar box. On the homepage the
  // bar rect does not match the toolbar's icon centre line.
  const endHeight = anchors.endHeight ?? 0;
  const endMid =
    anchors.endTop != null && endHeight > 0
      ? anchors.endTop + endHeight / 2
      : searchHeight / 2 + Math.max(0, (anchors.barHeight - searchHeight) / 2);
  const top = Math.max(0, endMid - searchHeight / 2);
  return { left, width, top };
}

/** True when the compact dock should be used (viewport below the 920px pin). */
export function isCompactDockViewport(viewportWidth: number): boolean {
  return viewportWidth < CHROME_WIDE_PIN_MIN_WIDTH_PX;
}
