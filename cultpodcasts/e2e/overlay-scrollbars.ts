import { test as base, type Browser, type Page } from "@playwright/test";

/**
 * `test` with a second browser that has overlay-style scrollbars (headless Chromium's hidden ones:
 * no gutter on a plain scroller, like macOS / mobile; an element with `scrollbar-gutter: stable`
 * still reserves one), for specs whose `launchOptions` show classic ones.
 *
 * `ignoreDefaultArgs: []` is needed: `launch()` inside the test runner inherits the file's
 * `launchOptions`. One browser per worker, closed at worker teardown with no time limit, as
 * Playwright does for its own: with several workers on Windows a close can outlast a test timeout.
 * Call `overlayBrowser()` to launch it on first use; close the contexts you open in it.
 */
export const test = base.extend<object, { overlayBrowser: () => Promise<Browser> }>({
  overlayBrowser: [
    async ({ playwright }, use) => {
      let launched: Promise<Browser> | undefined;
      await use(() => (launched ??= playwright.chromium.launch({ ignoreDefaultArgs: [] })));
      await (await launched)?.close();
    },
    { scope: "worker", timeout: 0 },
  ],
});

/** Width the page's browser gives a plain scroller's scrollbar: 0 when scrollbars are hidden. */
export function plainScrollbarWidth(page: Page): Promise<number> {
  return page.evaluate(() => {
    const probe = document.createElement("div");
    probe.style.overflow = "scroll";
    document.body.append(probe);
    const width = probe.offsetWidth - probe.clientWidth;
    probe.remove();
    return width;
  });
}
