import { test as base, type Browser, type Page } from "@playwright/test";

/**
 * `test` with a second browser that has overlay scrollbars (Chromium's own, like macOS / mobile: no
 * gutter, not even on an element with `scrollbar-gutter: stable`), for specs whose `launchOptions`
 * show classic ones. Headless Chromium's default hidden scrollbars are not enough: they still
 * reserve a stable gutter.
 *
 * `launch()` inside the test runner inherits the file's `launchOptions`, so everything that
 * matters is set here, including `headless` (a `--headed` run would otherwise change the scrollbars). One browser per worker, closed at worker teardown with no time limit, as
 * Playwright does for its own: with several workers on Windows a close can outlast a test timeout.
 * Call `overlayBrowser()` to launch it on first use; close the contexts you open in it.
 */
export const test = base.extend<object, { overlayBrowser: () => Promise<Browser> }>({
  overlayBrowser: [
    async ({ playwright }, use) => {
      let launched: Promise<Browser> | undefined;
      await use(() => (launched ??= playwright.chromium.launch({
        headless: true,
        ignoreDefaultArgs: ["--hide-scrollbars"],
        args: ["--enable-features=OverlayScrollbar"],
      })));
      await (await launched)?.close();
    },
    { scope: "worker", timeout: 0 },
  ],
});

/** Width the page's browser gives a plain scroller's scrollbar: 0 when scrollbars take no room. */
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
