# Item page hero description (#703)

The item page hero (`app-playable-detail-shell`, used by the podcast episode, film, TV show episode and
news report pages) renders its description with `app-hero-description`
(`src/app/hero-description/`). It gives D1 search hits, which carry the full description, the
homepage hero's clamp and expander ([homepage-hero.md](homepage-hero.md), HERO-DSC-001 / 003 / 006).

| Contract | Behaviour |
| --- | --- |
| Clamp | 5 lines wide, 4 at <=1280px, 3 at <=700px (same as the homepage hero). |
| Expander | Only when the text overflows the clamp. Round 32px `expand_more` button on the last visible line, bottom-right of the text column, over a fade. |
| Expanded | Clamp off; the full text shows up to `HERO_DESC_GROW.maxVh` (60vh) and the rest scrolls inside. Same column width, so nothing re-wraps. The `expand_less` button sits in a `HERO_DESC_GROW.toggleBandPx` (40px) band under the text and never covers a line. |
| Card contains the text | Expanded, the billboard locks at its collapsed height (`HERO-DSC-002`) with `overflow-x: clip; overflow-y: visible` so `.episode-backdrop` never resizes, zooms or re-crops (`HERO-DSC-004`). The hero (`z-index: 4`, solid `#0b0b0b`) overlays following rails; the wide `::before` card tightens its bottom inset to cover the chevron band. Playwright: short desc has no expander; tall desc shows one; expanded text stays inside the card and backdrop stays unchanged (homepage and every item-page kind). |
| Hero top (HERO-DSC-005) | On the wide, bottom-anchored billboard the hero's top stays put when expanding and the hero grows down (the shell pins it with `align-items: flex-start` + `margin-top` measured before the expanded state renders, via `(expandedChange)`). Stacked layouts are top-anchored already. The pin holds until the next collapse (`expandedChange` reports user toggles and resets on new text); a resize keeps it, drops it (with the billboard height lock) next frame if the billboard stacks, and measures one from the hero's current top if there was none. |
| Collapse | Back to the clamp with the first line at the top (scroll reset). A new item (text change) collapses. |
| Accessibility | `aria-expanded`, `aria-controls` (the text's id, `item-hero-desc` by default: fixed so SSR and hydration match), labels "Expand description" / "Collapse description". Expanded text is focusable for keyboard scrolling. |
| Azure (#702) | Azure and missing-engine hits are not routed through the component at all: the shell renders the plain `<p class="episode-hero__desc">` with the 180-character card text, exactly as before #703 (unit-tested: plain paragraph, class attribute only, no component host). |
| No D1 character cap | D1 descriptions are never cut by characters: `formatSearchDescription` returns the full trimmed text for D1 (a 50k-character description is all there when expanded and scrolls inside). Only the line clamp limits the collapsed view. |

The homepage hero is not touched by #703 and does not import this component. Labels, icons and the overflow rule live in `hero-description.ts`, used by the item page only:
`HeroDescToggleLabel`, `HeroDescToggleIcon`, `clampOverflows`).

Tests: `hero-description.component.spec.ts`, `hero-description.spec.ts`,
`playable-detail-shell.component.spec.ts` (unit) and `e2e/item-hero-description.spec.ts` (catalogue
Playwright suite: every kind at wide / medium / mobile; `npm run test:e2e:item-hero-desc`).