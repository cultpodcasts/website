import { describe, expect, it } from 'vitest';
import {
  CHROME_SEARCH_DOCK_INLINE_GAP_PX,
  CHROME_SEARCH_PIN_WIDTH_PX,
  CHROME_WIDE_PIN_MIN_WIDTH_PX,
  chromeSearchGapFromAnchors,
  chromeSearchPinWidth,
  shouldFillHeaderSearchGap,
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

function menuAnchors(viewportWidth: number, searchHeight = 40, barHeight = 52) {
  const siteRight = 8 + 42;
  const endLeft = viewportWidth - 8 - 40; // overflow menu
  return chromeSearchGapFromAnchors({
    siteRight,
    endLeft,
    viewportWidth,
    barHeight,
    searchHeight,
  });
}

function pinWouldOverlap(
  gap: { left: number; width: number },
  viewportWidth: number
): boolean {
  const pin = chromeSearchPinWidth(viewportWidth);
  const fieldLeft = (viewportWidth - pin) / 2;
  const fieldRight = fieldLeft + pin;
  return fieldLeft < gap.left || fieldRight > gap.left + gap.width;
}

describe('chrome search gap (toolbar Search vs +)', () => {
  it('caps the CSS pin at 640px and 100vw - 11rem', () => {
    expect(CHROME_SEARCH_PIN_WIDTH_PX).toBe(640);
    expect(CHROME_WIDE_PIN_MIN_WIDTH_PX).toBe(920);
    expect(CHROME_SEARCH_DOCK_INLINE_GAP_PX).toBe(12);
    expect(chromeSearchPinWidth(1400)).toBe(640);
    expect(chromeSearchPinWidth(768)).toBe(768 - 11 * 16);
    expect(chromeSearchPinWidth(768)).toBe(592);
  });

  it('measures the logo↔actions gap with the 12px inset', () => {
    const gap = signedInAnchors(768);
    expect(gap.left).toBe(LOGO_PAD + LOGO + 12);
    expect(gap.left + gap.width).toBe(768 - END_PAD - AVATAR - ADD_GAP - ADD - 12);
    expect(gap.width).toBeGreaterThan(120);
    expect(gap.top).toBeGreaterThanOrEqual(0);
  });

  it('fills the gap at 768px signed-in chrome, where the 640px pin overlaps +', () => {
    const gap = signedInAnchors(768);
    expect(pinWouldOverlap(gap, 768)).toBe(true);
    expect(
      shouldFillHeaderSearchGap({ gap, viewportWidth: 768 })
    ).toBe(true);
  });

  it('fills mid widths where the centred pin still clips the right icons even if the gap is >= 640', () => {
    const gap = signedInAnchors(840);
    expect(gap.width).toBeGreaterThanOrEqual(640);
    expect(pinWouldOverlap(gap, 840)).toBe(true);
    expect(
      shouldFillHeaderSearchGap({ gap, viewportWidth: 840 })
    ).toBe(true);
  });

  it('docks below the 920px CSS breakpoint even if a 40px-icon pin would fit (900px)', () => {
    const gap = signedInAnchors(900);
    expect(
      shouldFillHeaderSearchGap({ gap, viewportWidth: 900 })
    ).toBe(true);
  });

  it('keeps the centred 640px pin at and above 920px (920, 985, 1100, 1400)', () => {
    for (const width of [920, 985, 1100, 1400]) {
      const gap = signedInAnchors(width, 48);
      expect(
        shouldFillHeaderSearchGap({ gap, viewportWidth: width })
      ).toBe(false);
    }
  });

  it('always fills on narrow chrome, including the overflow-menu layout', () => {
    for (const width of [360, 400, 599, 700]) {
      const gap = width < 600 ? menuAnchors(width) : signedInAnchors(width);
      expect(
        shouldFillHeaderSearchGap({
          gap,
          viewportWidth: width,
          narrowChrome: true,
        })
      ).toBe(true);
    }
  });

  it('fills at 701–848 signed-in widths that are above the narrow breakpoint', () => {
    for (const width of [701, 768, 820, 848]) {
      const gap = signedInAnchors(width);
      expect(
        shouldFillHeaderSearchGap({ gap, viewportWidth: width, narrowChrome: false })
      ).toBe(true);
    }
  });
});
