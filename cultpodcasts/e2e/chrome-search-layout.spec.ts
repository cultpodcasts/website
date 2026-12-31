import { test, expect, type Page } from "@playwright/test";
import { buildChromeSearchLayoutDocument } from "./chrome-search-layout/build-harness";
import {
  chromeSearchGapFromAnchors,
  isCompactDockViewport
} from "../src/app/chrome-search-gap";

/**
 * CHROME-HIT-001: the home overlay field must remain the topmost hit at its
 * centre while scrolling (not tucked under the fixed logo bar). Previous
 * checks used computed visibility/opacity, which stay "visible" when the bar
 * paints over the field.
 *
 * Compiles real app.component.sass into a light-DOM harness (no Angular).
 */

type HitReport = {
  ok: boolean;
  reason: string;
  hit: string | null;
  visibility?: string;
  opacity?: string;
  slotZIndex?: string | null;
  position?: string;
  width: number;
  top: number;
  stuck: boolean;
  scrollY: number;
};

async function openHarness(page: Page, shell: "home" | "browse" = "home"): Promise<void> {
  await page.setContent(buildChromeSearchLayoutDocument(shell), { waitUntil: "domcontentloaded" });
}

async function hit(page: Page): Promise<HitReport> {
  return page.evaluate(() => (window as unknown as { __chromeSearchHit: () => HitReport }).__chromeSearchHit());
}

/** Scroll, sync and hit-test in one round trip: a sweep makes too many to send them one by one. */
async function hitAt(page: Page, scrollY: number): Promise<HitReport> {
  return page.evaluate((sy) => {
    const w = window as unknown as { __chromeSearchSync: () => void; __chromeSearchHit: () => HitReport };
    window.scrollTo(0, sy);
    w.__chromeSearchSync();
    return w.__chromeSearchHit();
  }, scrollY);
}

test.describe("home chrome search overlay (CHROME-HIT-001)", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("CHROME-HIT-001: search stays hittable and 640px-class width through dock and undock", async ({ page }) => {
    await openHarness(page);

    const rest = await hit(page);
    expect(rest.ok, `rest: ${JSON.stringify(rest)}`).toBe(true);
    expect(rest.stuck).toBe(false);
    expect(rest.position).toBe("sticky");
    expect(rest.slotZIndex).toBe("auto");
    expect(rest.width).toBeLessThanOrEqual(660);
    expect(rest.width).toBeGreaterThanOrEqual(480);

    const failures: HitReport[] = [];
    let prevTop = rest.top;
    for (let y = 0; y <= 240; y += 4) {
      const report = await hitAt(page, y);
      const jump = report.top - prevTop;
      // 4px scroll steps: top should ease up or hold — not teleport into the bar.
      if (!report.ok || report.width > 700 || jump > 3 || jump < -10) {
        failures.push({ ...report, reason: `${report.reason} jump=${jump}` });
      }
      prevTop = report.top;
    }
    expect(failures, failures.map((f) => JSON.stringify(f)).join("\n")).toEqual([]);

    await page.evaluate(() => window.scrollTo(0, 180));
    await page.evaluate(() => (window as unknown as { __chromeSearchSync: () => void }).__chromeSearchSync());
    const mid = await hit(page);
    expect(mid.ok, `mid: ${JSON.stringify(mid)}`).toBe(true);
    expect(mid.stuck).toBe(true);
    expect(mid.position).toBe("fixed");
    expect(mid.hit).not.toBe("app-toolbar");
    expect(mid.slotZIndex).toBe("auto");
    expect(mid.width).toBeLessThanOrEqual(660);
    expect(Math.abs(mid.width - rest.width)).toBeLessThanOrEqual(24);

    await page.evaluate(() => window.scrollTo(0, 0));
    await page.evaluate(() => (window as unknown as { __chromeSearchSync: () => void }).__chromeSearchSync());
    const top = await hit(page);
    expect(top.ok, `top: ${JSON.stringify(top)}`).toBe(true);
    expect(top.stuck).toBe(false);
    expect(top.width).toBeLessThanOrEqual(660);
  });

  test("CHROME-HIT-001: a single jump past the bar still leaves the field hittable", async ({ page }) => {
    await openHarness(page);
    await page.evaluate(() => window.scrollTo(0, 96));
    await page.evaluate(() => (window as unknown as { __chromeSearchSync: () => void }).__chromeSearchSync());
    const report = await hit(page);
    expect(report.ok, JSON.stringify(report)).toBe(true);
    expect(report.stuck).toBe(true);
    expect(report.width).toBeLessThanOrEqual(660);
  });
});

test.describe("browse chrome search (CHROME-HIT-002)", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("CHROME-HIT-002: wide browse/podcast search is the same 640px pin, not the logo↔actions gap", async ({ page }) => {
    await openHarness(page, "browse");
    const report = await hit(page);
    expect(report.ok, JSON.stringify(report)).toBe(true);
    expect(report.stuck).toBe(true);
    expect(report.position).toBe("fixed");
    expect(report.width).toBeLessThanOrEqual(660);
    expect(report.width).toBeGreaterThanOrEqual(480);
    expect(report.top).toBeLessThan(40);
    expect(report.hit).not.toBe("app-toolbar");
  });
});

test.describe("narrow chrome search slot (CHROME-HIT-003)", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("CHROME-HIT-003: narrow home slot collapses so the hero sits under the bar", async ({ page }) => {
    await openHarness(page);
    await page.evaluate(() => {
      document.getElementById("body")?.classList.add("chrome-stuck");
      document.getElementById("chromeSearch")?.classList.add("chrome-search--docked");
    });
    const geometry = await page.evaluate(() => {
      const bar = document.getElementById("chromeBar")?.getBoundingClientRect();
      const slot = document.querySelector(".chrome-search-slot")?.getBoundingClientRect();
      const nflx = document.querySelector(".nflx")?.getBoundingClientRect();
      return {
        slotH: slot ? Math.round(slot.height) : -1,
        nflxTop: nflx ? Math.round(nflx.top) : -1,
        barBottom: bar ? Math.round(bar.bottom) : -1
      };
    });
    expect(geometry.slotH, JSON.stringify(geometry)).toBeLessThanOrEqual(1);
    expect(geometry.nflxTop, JSON.stringify(geometry)).toBeLessThanOrEqual(1);
  });
});

type Box = { id: string; x: number; y: number; w: number; h: number };

function visible(box: Box): boolean {
  return box.w > 0.5 && box.h > 0.5;
}

function overlap(a: Box, b: Box, slack = 0.5): boolean {
  return (
    visible(a) &&
    visible(b) &&
    a.x + a.w - slack > b.x &&
    b.x + b.w - slack > a.x &&
    a.y + a.h - slack > b.y &&
    b.y + b.h - slack > a.y
  );
}

async function collectToolbarBoxes(page: Page): Promise<Box[]> {
  return page.evaluate(() => {
    const ids = ["site", "searchboxwrapper", "searchcta", "add-podcast", "avatar", "menu"];
    return ids.map((id) => {
      const el = document.getElementById(id);
      if (!el || el.getClientRects().length === 0) {
        return { id, x: 0, y: 0, w: 0, h: 0 };
      }
      const r = el.getBoundingClientRect();
      return { id, x: r.left, y: r.top, w: r.width, h: r.height };
    });
  });
}

/** Mirrors AppComponent.layoutDockedSearch using the shared geometry helper. */
async function layoutDockedSearch(page: Page): Promise<void> {
  const anchors = await page.evaluate(() => {
    const bar = document.getElementById("chromeBar");
    const search = document.getElementById("chromeSearch");
    const site = bar?.querySelector("#site") as HTMLElement | null;
    const social = bar?.querySelector("#socialbuttons") as HTMLElement | null;
    const menu = bar?.querySelector("button#menu") as HTMLElement | null;
    const socialVisible = !!social && social.getClientRects().length > 0;
    const end = socialVisible ? social : menu;
    const siteAnchor = (site?.querySelector("img") as HTMLElement | null) ?? site;
    if (!bar || !search || !siteAnchor || !end) {
      return null;
    }
    const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
    const add = (bar.querySelector("#add-podcast") ?? bar.querySelector('img[alt="Add Podcast"]')) as HTMLElement | null;
    const avatar = (bar.querySelector("#avatar") ?? bar.querySelector('img[alt="Profile"]')) as HTMLElement | null;
    const addVisible = !!add && add.getClientRects().length > 0;
    const avatarVisible = !!avatar && avatar.getClientRects().length > 0;
    const vertical = (addVisible ? add : avatarVisible ? avatar : end)!;
    const verticalRect = vertical.getBoundingClientRect();
    return {
      siteRight: siteAnchor.getBoundingClientRect().right,
      endLeft: end.getBoundingClientRect().left,
      viewportWidth: window.innerWidth,
      barHeight: Math.max(bar.getBoundingClientRect().height, 52),
      searchHeight: search.offsetHeight || 40,
      remPx: Number.isFinite(rem) && rem > 0 ? rem : 16,
      narrowChrome: window.matchMedia("(max-width: 700px)").matches,
      endTop: verticalRect.top,
      endHeight: verticalRect.height
    };
  });
  if (!anchors) {
    return;
  }
  const gap = chromeSearchGapFromAnchors(anchors);
  const fillGap = isCompactDockViewport(anchors.viewportWidth);
  await page.evaluate(
    ({ gap, fillGap }) => {
      const search = document.getElementById("chromeSearch");
      if (!search) {
        return;
      }
      search.classList.toggle("chrome-search--docked", fillGap);
      if (!fillGap) {
        search.style.left = "";
        search.style.right = "";
        search.style.width = "";
        search.style.top = "";
        search.style.transform = "";
        search.style.marginLeft = "";
        search.style.marginRight = "";
        return;
      }
      search.style.right = "auto";
      search.style.width = `${gap.width}px`;
      search.style.marginLeft = "0";
      search.style.marginRight = "0";
      search.style.left = `${gap.left}px`;
      search.style.top = `${gap.top}px`;
      search.style.transform = "none";
    },
    { gap, fillGap }
  );
}

test.describe("toolbar Search vs add/profile (CHROME-HIT-004)", () => {
  test("CHROME-HIT-004: Search and toolbar icons never overlap from 360 to 1400 (signed-in chrome)", async ({
    page
  }) => {
    await openHarness(page, "browse");
    const widths = [360, 400, 599, 600, 700, 701, 768, 820, 840, 900, 1024, 1100, 1280, 1400];
    const failures: string[] = [];
    for (const width of widths) {
      await page.setViewportSize({ width, height: 900 });
      await layoutDockedSearch(page);
      const boxes = await collectToolbarBoxes(page);
      const searchBits = boxes.filter((b) => b.id === "searchcta" || b.id === "searchboxwrapper");
      const icons = boxes.filter((b) => ["site", "add-podcast", "avatar", "menu"].includes(b.id));
      for (const search of searchBits) {
        for (const icon of icons) {
          if (overlap(search, icon)) {
            failures.push(
              `${width}px: ${search.id} overlaps ${icon.id} search=${JSON.stringify(search)} icon=${JSON.stringify(icon)}`
            );
          }
        }
      }
      const cta = boxes.find((b) => b.id === "searchcta");
      const field = boxes.find((b) => b.id === "searchboxwrapper");
      if (cta && field && overlap(cta, field)) {
        failures.push(`${width}px: searchcta overlaps searchboxwrapper`);
      }
    }
    expect(failures, failures.join("\n")).toEqual([]);
  });
});


test.describe("homepage docked search width (CHROME-HIT-004 home)", () => {
  test("CHROME-HIT-004: homepage field fills the logo↔menu gap at 390 and 560", async ({ page }) => {
    const failures: string[] = [];
    for (const width of [390, 560]) {
      await page.setViewportSize({ width, height: 900 });
      await openHarness(page, "home");
      await page.evaluate(() => document.getElementById("body")?.classList.add("chrome-stuck"));
      await layoutDockedSearch(page);
      const search = await page.locator("#chromeSearch").boundingBox();
      const cta = await page.locator("#searchcta").boundingBox();
      const menu = await page.locator("#menu").boundingBox();
      if (!search || !cta) {
        failures.push(`${width}px: missing search`);
        continue;
      }
      const gapWidth = await page.evaluate(() => {
        const bar = document.getElementById("chromeBar");
        const site = bar?.querySelector("#site") as HTMLElement | null;
        const social = bar?.querySelector("#socialbuttons") as HTMLElement | null;
        const menuEl = bar?.querySelector("button#menu") as HTMLElement | null;
        const socialVisible = !!social && social.getClientRects().length > 0;
        const end = socialVisible ? social : menuEl;
        const siteAnchor = (site?.querySelector("img") as HTMLElement | null) ?? site;
        if (!siteAnchor || !end) {
          return null;
        }
        return Math.max(120, Math.round(end.getBoundingClientRect().left - 12) - Math.round(siteAnchor.getBoundingClientRect().right + 12));
      });
      if (gapWidth == null) {
        failures.push(`${width}px: could not measure gap`);
        continue;
      }
      if (Math.abs(search.width - gapWidth) > 4) {
        failures.push(`${width}px: search width ${search.width.toFixed(1)} != gap ${gapWidth}`);
      }
      const clamped = width - 11 * 16;
      if (search.width <= clamped + 1) {
        failures.push(`${width}px: search still clamped to 100vw-11rem (${clamped})`);
      }
      if (menu && menu.width > 0.5 && cta.x + cta.width - 0.5 > menu.x) {
        failures.push(`${width}px: Search overlaps the menu`);
      }
    }
    expect(failures, failures.join("\n")).toEqual([]);
  });

  test("CHROME-HIT-004: homepage docked at 768/800 leaves a gap between Search and +", async ({ page }) => {
    const failures: string[] = [];
    for (const width of [768, 800]) {
      await page.setViewportSize({ width, height: 900 });
      await openHarness(page, "home");
      let stuck = false;
      for (let y = 0; y <= 480; y += 24) {
        await page.evaluate((sy) => window.scrollTo(0, sy), y);
        await page.evaluate(() => (window as unknown as { __chromeSearchSync: () => void }).__chromeSearchSync());
        stuck = await page.evaluate(() => document.getElementById("body")?.classList.contains("chrome-stuck") === true);
        if (stuck) {
          break;
        }
      }
      if (!stuck) {
        failures.push(`${width}px: homepage did not dock`);
        continue;
      }
      await layoutDockedSearch(page);
      const boxes = await collectToolbarBoxes(page);
      const cta = boxes.find((b) => b.id === "searchcta");
      const add = boxes.find((b) => b.id === "add-podcast");
      if (!cta || !add || !visible(cta) || !visible(add)) {
        failures.push(`${width}px: missing Search or +`);
        continue;
      }
      if (overlap(cta, add)) {
        failures.push(`${width}px: Search overlaps + cta=${JSON.stringify(cta)} add=${JSON.stringify(add)}`);
      }
      const gap = add.x - (cta.x + cta.w);
      if (gap < 8) {
        failures.push(`${width}px: Search/+ gap is only ${gap.toFixed(1)}px`);
      }
    }
    expect(failures, failures.join("\n")).toEqual([]);
  });
});

test.describe("docked search centre line (CHROME-HIT-004 valign)", () => {
  test("CHROME-HIT-004: field, Search and + share a centre line at 768/800/900/919 on home and browse", async ({
    page
  }) => {
    const mid = (b: Box) => b.y + b.h / 2;
    const failures: string[] = [];
    for (const shell of ["home", "browse"] as const) {
      for (const width of [768, 800, 900, 919]) {
        await page.setViewportSize({ width, height: 900 });
        await openHarness(page, shell);
        if (shell === "home") {
          let stuck = false;
          for (let y = 0; y <= 480; y += 24) {
            await page.evaluate((sy) => window.scrollTo(0, sy), y);
            await page.evaluate(() => (window as unknown as { __chromeSearchSync: () => void }).__chromeSearchSync());
            stuck = await page.evaluate(
              () => document.getElementById("body")?.classList.contains("chrome-stuck") === true
            );
            if (stuck) {
              break;
            }
          }
          if (!stuck) {
            failures.push(`${shell} ${width}px: did not dock`);
            continue;
          }
        }
        await layoutDockedSearch(page);
        const boxes = await collectToolbarBoxes(page);
        const field = boxes.find((b) => b.id === "searchboxwrapper");
        const cta = boxes.find((b) => b.id === "searchcta");
        const add = boxes.find((b) => b.id === "add-podcast");
        if (!field || !cta || !add || !visible(field) || !visible(cta) || !visible(add)) {
          failures.push(`${shell} ${width}px: missing field, Search or +`);
          continue;
        }
        const mids = { field: mid(field), search: mid(cta), add: mid(add) };
        if (Math.abs(mids.field - mids.search) > 1 || Math.abs(mids.search - mids.add) > 1) {
          failures.push(
            `${shell} ${width}px: centres field=${mids.field.toFixed(2)} Search=${mids.search.toFixed(2)} +=${mids.add.toFixed(2)}`
          );
        }
      }
    }
    expect(failures, failures.join("\n")).toEqual([]);
  });
});

test.describe("wide toolbar height alignment (CHROME-HIT-005)", () => {
  test("CHROME-HIT-005: on the wide pin, field and Search share a box and icons share the same centre line", async ({
    page
  }) => {
    await openHarness(page, "browse");
    const widths = [985, 1100, 1280, 1400];
    const failures: string[] = [];
    for (const width of widths) {
      await page.setViewportSize({ width, height: 900 });
      await layoutDockedSearch(page);
      const boxes = await collectToolbarBoxes(page);
      const cta = boxes.find((b) => b.id === "searchcta");
      const field = boxes.find((b) => b.id === "searchboxwrapper");
      if (!cta || !field || !visible(cta) || !visible(field)) {
        failures.push(`${width}px: missing field or Search`);
        continue;
      }
      if (Math.abs(cta.y - field.y) > 1 || Math.abs(cta.y + cta.h - (field.y + field.h)) > 1) {
        failures.push(
          `${width}px: Search and field tops/bottoms differ cta=${JSON.stringify(cta)} field=${JSON.stringify(field)}`
        );
      }
      const mid = (b: Box) => b.y + b.h / 2;
      const line = mid(cta);
      for (const id of ["site", "add-podcast", "avatar"]) {
        const icon = boxes.find((b) => b.id === id);
        if (!icon || !visible(icon)) {
          failures.push(`${width}px: missing ${id}`);
          continue;
        }
        if (Math.abs(mid(icon) - line) > 1) {
          failures.push(
            `${width}px: ${id} mid=${mid(icon).toFixed(2)} off Search mid=${line.toFixed(2)} icon=${JSON.stringify(icon)}`
          );
        }
      }
    }
    expect(failures, failures.join("\n")).toEqual([]);
  });
});

async function openSsrHarness(page: Page): Promise<void> {
  await page.setContent(buildChromeSearchLayoutDocument("browse", { ssrClasses: true, scripts: false }), {
    waitUntil: "domcontentloaded"
  });
}

test.describe("first paint before JS (CHROME-HIT-006)", () => {
  test("CHROME-HIT-006: SSR classes do not overlap at 655, 768, 985 or 1400 before any layout JS", async ({
    page
  }) => {
    const widths = [655, 768, 985, 1400];
    const failures: string[] = [];
    for (const width of widths) {
      await page.setViewportSize({ width, height: 900 });
      await openSsrHarness(page);
      const boxes = await collectToolbarBoxes(page);
      const searchBits = boxes.filter((b) => b.id === "searchcta" || b.id === "searchboxwrapper");
      const icons = boxes.filter((b) => ["site", "add-podcast", "avatar", "menu"].includes(b.id));
      for (const search of searchBits) {
        if (!visible(search)) {
          failures.push(`${width}px: ${search.id} not visible`);
          continue;
        }
        for (const icon of icons) {
          if (overlap(search, icon)) {
            failures.push(
              `${width}px first-paint: ${search.id} overlaps ${icon.id} search=${JSON.stringify(search)} icon=${JSON.stringify(icon)}`
            );
          }
        }
      }
      const cta = boxes.find((b) => b.id === "searchcta");
      const field = boxes.find((b) => b.id === "searchboxwrapper");
      const add = boxes.find((b) => b.id === "add-podcast");
      if (cta && field && overlap(cta, field)) {
        failures.push(`${width}px first-paint: searchcta overlaps searchboxwrapper`);
      }
      if (width < 920) {
        if (cta && (cta.h < 36 || cta.h > 42)) {
          failures.push(`${width}px first-paint: expected compact Search, h=${cta.h}`);
        }
        if (add && visible(add) && add.h > 42) {
          failures.push(`${width}px first-paint: + should stay compact, h=${add.h}`);
        }
      } else {
        if (cta && field && (Math.abs(cta.y - field.y) > 1 || Math.abs(cta.y + cta.h - (field.y + field.h)) > 1)) {
          failures.push(`${width}px first-paint: field and Search tops/bottoms differ`);
        }
        if (cta && Math.abs(cta.h - 48) > 1) {
          failures.push(`${width}px first-paint: expected 48px Search, h=${cta.h}`);
        }
      }
    }
    expect(failures, failures.join("\n")).toEqual([]);
  });

  test("CHROME-HIT-006: JS gap refine does not shift the header enough to count as CLS", async ({ page }) => {
    const widths = [655, 768, 985, 1400];
    const failures: string[] = [];
    for (const width of widths) {
      await page.setViewportSize({ width, height: 900 });
      await openSsrHarness(page);
      const before = await collectToolbarBoxes(page);
      await layoutDockedSearch(page);
      const after = await collectToolbarBoxes(page);
      const ids = ["site", "searchboxwrapper", "searchcta", "add-podcast", "avatar"];
      // Docked CSS fallback may tighten left/width by a few pixels; the wide pin must not move.
      const maxDx = width < 920 ? 20 : 1;
      const maxDy = width < 920 ? 2 : 1;
      for (const id of ids) {
        const a = before.find((b) => b.id === id);
        const b = after.find((b) => b.id === id);
        if (!a || !b || !visible(a) || !visible(b)) {
          continue;
        }
        const dx = Math.abs(a.x - b.x);
        const dy = Math.abs(a.y - b.y);
        const dw = Math.abs(a.w - b.w);
        const dh = Math.abs(a.h - b.h);
        if (dx > maxDx || dy > maxDy || dh > 1) {
          failures.push(
            `${width}px ${id} shifted dx=${dx.toFixed(1)} dy=${dy.toFixed(1)} dw=${dw.toFixed(1)} dh=${dh.toFixed(1)} maxDx=${maxDx}`
          );
        }
      }
      const cta = after.find((b) => b.id === "searchcta");
      const add = after.find((b) => b.id === "add-podcast");
      if (cta && add && overlap(cta, add)) {
        failures.push(`${width}px after refine: Search overlaps +`);
      }
    }
    expect(failures, failures.join("\n")).toEqual([]);
  });
});
