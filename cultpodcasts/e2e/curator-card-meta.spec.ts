import { test, expect } from "@playwright/test";
import * as sass from "sass";
import { join } from "node:path";

/**
 * CARD-META-001 (#759): the language flag on curator cards (the episode, film, TV episode and
 * news report cards share the `curator-card__meta` line) must not sit against the duration.
 *
 * Compiles the real global `styles.scss` into a light-DOM harness (no Angular) and appends
 * Material's `.mat-mdc-card-subtitle { display: block }` AFTER it, the order Material injects it
 * at runtime: the order that made a bare `.curator-card__meta` rule lose.
 */
const stylesPath = join(process.cwd(), "src", "styles.scss");

function harness(withFlag: boolean): string {
  const css = sass.compile(stylesPath, {
    style: "expanded",
    loadPaths: [join(process.cwd(), "node_modules")],
    quietDeps: true,
    logger: sass.Logger.silent
  }).css;
  const materialAfter = ".mat-mdc-card-title, .mat-mdc-card-subtitle { display: block; margin: 0; }";
  const flag = withFlag
    ? `<span class="curator-card__lang" id="flag">\u{1F1EF}\u{1F1F5}</span>`
    : "";
  return `<!doctype html><html><head><style>${css}</style><style>${materialAfter}</style></head>
<body><div style="width:360px"><mat-card-subtitle class="mat-mdc-card-subtitle curator-card__meta" id="meta">
<span id="date">12 Dec 2026 8:00 [0:45:28]</span>${flag}
</mat-card-subtitle></div></body></html>`;
}

for (const width of [1280, 390]) {
  test.describe(`curator card meta line at ${width}px`, () => {
    test.use({ viewport: { width, height: 800 } });

    test(`CARD-META-001: flag is visibly separated from the duration (${width}px)`, async ({ page }) => {
      await page.setContent(harness(true), { waitUntil: "domcontentloaded" });
      const gap = await page.evaluate(() => {
        const d = document.getElementById("date")!.getBoundingClientRect();
        const f = document.getElementById("flag")!.getBoundingClientRect();
        return f.left - d.right;
      });
      expect(gap).toBeGreaterThanOrEqual(4);
    });

    test(`CARD-META-001: no flag leaves no trailing gap (${width}px)`, async ({ page }) => {
      await page.setContent(harness(false), { waitUntil: "domcontentloaded" });
      const slack = await page.evaluate(() => {
        const m = document.getElementById("meta")!.getBoundingClientRect();
        const d = document.getElementById("date")!.getBoundingClientRect();
        return m.right - d.right;
      });
      expect(slack).toBeLessThanOrEqual(1);
    });
  });
}
