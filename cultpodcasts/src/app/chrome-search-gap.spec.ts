import { describe, expect, it } from 'vitest';
import {
  CHROME_COMPACT_SEARCH_HEIGHT_PX,
  CHROME_SEARCH_DOCK_INLINE_GAP_PX,
  CHROME_SEARCH_PIN_WIDTH_PX,
  CHROME_WIDE_PIN_MIN_WIDTH_PX,
  chromeSearchGapFromAnchors,
  isCompactDockViewport,
} from './chrome-search-gap';

/** Typical signed-in toolbar: 12px pad, 42px logo, 40px +, 12px gap, 40px avatar. */
const LOGO_PAD = 12;
const LOGO = 42;
const END_PAD = 12;
const ADD = 40;
const ADD_GAP = 12;
const AVATAR = 40;

function signedInAnchors(viewportWidth: number, searchHeight = 48, barHeight = 58) {
  const siteRight = LOGO_PAD + LOGO;
  const endLeft = viewportWidth - END_PAD - AVATAR - ADD_GAP - ADD;
  return chromeSearchGapFromAnchors({
    siteRight,
    endLeft,
    viewportWidth,
    barHeight,
    searchHeight,
  });
}

describe('chrome search gap (toolbar Search vs +)', () => {
  it('exports the 640px pin and 920px compact-dock threshold', () => {
    expect(CHROME_SEARCH_PIN_WIDTH_PX).toBe(640);
    expect(CHROME_WIDE_PIN_MIN_WIDTH_PX).toBe(920);
    expect(CHROME_SEARCH_DOCK_INLINE_GAP_PX).toBe(12);
    expect(CHROME_COMPACT_SEARCH_HEIGHT_PX).toBe(40);
  });

  it('measures the logo↔actions gap with the 12px inset', () => {
    const gap = signedInAnchors(768);
    expect(gap.left).toBe(LOGO_PAD + LOGO + 12);
    expect(gap.left + gap.width).toBe(768 - END_PAD - AVATAR - ADD_GAP - ADD - 12);
    expect(gap.width).toBeGreaterThan(120);
    expect(gap.top).toBeGreaterThanOrEqual(0);
  });

  it('centres the field on the end-control mid line, not the bar box', () => {
    const gap = chromeSearchGapFromAnchors({
      siteRight: 54,
      endLeft: 700,
      viewportWidth: 768,
      barHeight: 58,
      searchHeight: 40,
      endTop: 11.5,
      endHeight: 40,
    });
    expect(gap.top).toBe(11.5);
  });

  it('falls back to the bar mid line when the end control has no height', () => {
    const gap = chromeSearchGapFromAnchors({
      siteRight: 54,
      endLeft: 700,
      viewportWidth: 768,
      barHeight: 58,
      searchHeight: 40,
    });
    expect(gap.top).toBe((58 - 40) / 2);
  });

  it('uses the compact dock below 920px (919) and the 640px pin at 920 and above', () => {
    expect(isCompactDockViewport(919)).toBe(true);
    expect(isCompactDockViewport(701)).toBe(true);
    expect(isCompactDockViewport(900)).toBe(true);
    expect(isCompactDockViewport(920)).toBe(false);
    expect(isCompactDockViewport(985)).toBe(false);
    expect(isCompactDockViewport(1400)).toBe(false);
  });
});
