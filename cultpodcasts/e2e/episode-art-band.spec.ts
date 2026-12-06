import { expect, Page, test } from "@playwright/test";
import { GuidService } from "../src/app/guid.service";
import { catalogueE2eOrigin as appOrigin } from "./catalogue-origin";

const id = "00112233-4455-4677-8899-aabbccddeeff";
const guids = new GuidService();
const SIXTEEN_NINE = 16 / 9;

function art(width: number, height: number): string {
	return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">` +
		`<defs><linearGradient id="g" x1="0" x2="1"><stop offset="0" stop-color="#c0392b"/><stop offset="1" stop-color="#2980b9"/></linearGradient></defs>` +
		`<rect width="100%" height="100%" fill="url(#g)"/></svg>`;
}

/** Episode page whose art is served at the given pixel size (aspect = width / height). */
async function openEpisode(page: Page, art_: { width: number; height: number }) {
	await page.route("**/*", async (route) => {
		const url = route.request().url();
		if (url.startsWith(appOrigin)) {
			await route.continue();
			return;
		}
		if (url.startsWith("https://art.test/")) {
			await route.fulfill({ status: 200, contentType: "image/svg+xml", body: art(art_.width, art_.height) });
			return;
		}
		if (route.request().method() === "POST" && url.includes("/search")) {
			const filter = String(route.request().postDataJSON()?.filter ?? "");
			const hit = filter.includes("eq 'Show'") || filter.includes(id)
				? [{
					id,
					title: "In The News",
					seriesName: "Show",
					description: "Desc",
					contentKind: "Episode",
					release: "2026-01-02T00:00:00.000Z",
					duration: "01:00:00",
					image: "https://art.test/art.svg"
				}]
				: [];
			await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ value: hit }) });
			return;
		}
		await route.fulfill({ status: 200, contentType: "application/json", body: "{}" });
	});
	await page.goto(`/podcast/Show/${guids.toBase64(id)}`);
	await expect(page.getByRole("heading", { name: "In The News" })).toBeVisible();
	// Art aspect is read from the loaded image; the layout switches once it has.
	await expect(page.locator(".episode-billboard.has-art-aspect")).toHaveCount(1);
}

async function geometry(page: Page) {
	return page.locator(".episode-billboard").evaluate((billboard) => {
		const box = (selector: string) => {
			const el = billboard.querySelector(selector) as HTMLElement | null;
			return el ? el.getBoundingClientRect() : null;
		};
		const backdrop = box(".episode-backdrop")!;
		const left = billboard.querySelector(".episode-backdrop__edge--left") as HTMLElement;
		const right = billboard.querySelector(".episode-backdrop__edge--right") as HTMLElement;
		const focus = box(".episode-backdrop__focus-slot")!;
		return {
			backdropW: backdrop.width,
			backdropH: backdrop.height,
			focusW: focus.width,
			focusH: focus.height,
			leftEdgeW: left.getBoundingClientRect().width,
			rightEdgeW: right.getBoundingClientRect().width,
			leftEdgeShown: getComputedStyle(left).display !== "none",
			titleTop: box(".episode-hero__title")!.top,
			heroTop: box(".episode-hero")!.top,
			flexDirection: getComputedStyle(billboard).flexDirection
		};
	});
}

test.describe("episode art band (#752)", () => {
	test("narrow: square art becomes a 16:9 band with smeared sides and the title moves up", async ({ page }) => {
		await page.setViewportSize({ width: 400, height: 800 });
		await openEpisode(page, { width: 600, height: 600 });
		const g = await geometry(page);
		expect(g.backdropH).toBeCloseTo(400 / SIXTEEN_NINE, 0);
		// The sharp art stays square, inside the shorter band.
		expect(g.focusW).toBeCloseTo(g.backdropH, 0);
		expect(g.focusH).toBeCloseTo(g.backdropH, 0);
		// Both gutters are filled by the edge smear.
		expect(g.leftEdgeShown).toBe(true);
		expect(g.leftEdgeW).toBeCloseTo((400 - g.focusW) / 2, 0);
		expect(g.rightEdgeW).toBeCloseTo((400 - g.focusW) / 2, 0);
		// Title sits well above where a 400px-tall square band would have put it.
		expect(g.titleTop).toBeLessThan(400);
	});

	test("narrow: 16:9 art keeps its full frame and has no smear gutters", async ({ page }) => {
		await page.setViewportSize({ width: 400, height: 800 });
		await openEpisode(page, { width: 1280, height: 720 });
		const g = await geometry(page);
		expect(g.backdropH).toBeCloseTo(400 / SIXTEEN_NINE, 0);
		expect(g.focusW).toBeCloseTo(400, 0);
		expect(g.leftEdgeW).toBeCloseTo(0, 0);
		expect(g.rightEdgeW).toBeCloseTo(0, 0);
	});

	test("narrow: art wider than 16:9 keeps its own aspect", async ({ page }) => {
		await page.setViewportSize({ width: 400, height: 800 });
		await openEpisode(page, { width: 1200, height: 500 });
		const g = await geometry(page);
		expect(g.backdropH).toBeCloseTo(400 / 2.4, 0);
		expect(g.focusW).toBeCloseTo(400, 0);
	});

	test("tablet width: a square band is capped by height, 16:9 is not", async ({ page }) => {
		await page.setViewportSize({ width: 800, height: 600 });
		await openEpisode(page, { width: 600, height: 600 });
		const square = await geometry(page);
		expect(square.backdropH).toBeLessThanOrEqual(320.5);
		expect(square.backdropH).toBeLessThan(800 / SIXTEEN_NINE - 20);
		expect(square.focusW).toBeCloseTo(square.backdropH, 0);
		expect(square.leftEdgeW).toBeGreaterThan(100);
	});

	test("tablet width: 16:9 art is not capped", async ({ page }) => {
		await page.setViewportSize({ width: 800, height: 600 });
		await openEpisode(page, { width: 1280, height: 720 });
		const g = await geometry(page);
		expect(g.backdropH).toBeCloseTo(800 / SIXTEEN_NINE, 0);
		expect(g.focusW).toBeCloseTo(800, 0);
	});

	test("narrow: 2:3 portrait art keeps its 2:3 slot inside a 16:9 band with smeared sides", async ({ page }) => {
		await page.setViewportSize({ width: 400, height: 800 });
		await openEpisode(page, { width: 400, height: 600 });
		const g = await geometry(page);
		expect(g.backdropH).toBeCloseTo(400 / SIXTEEN_NINE, 0);
		expect(g.backdropW).toBeCloseTo(400, 0);
		// Focus slot keeps the art's 2:3 ratio, sitting in the shorter 16:9 band.
		expect(g.focusH).toBeCloseTo(g.backdropH, 0);
		expect(g.focusW).toBeCloseTo(g.backdropH * (2 / 3), 0);
		expect(g.leftEdgeShown).toBe(true);
		expect(g.leftEdgeW).toBeCloseTo((400 - g.focusW) / 2, 0);
		expect(g.rightEdgeW).toBeCloseTo((400 - g.focusW) / 2, 0);
		expect(g.titleTop).toBeLessThan(400);
	});

	test("at 899px the billboard is still stacked; at 900px copy overlays the backdrop", async ({ page }) => {
		await page.setViewportSize({ width: 899, height: 800 });
		await openEpisode(page, { width: 1280, height: 720 });
		const stacked = await geometry(page);
		expect(stacked.flexDirection).toBe("column");
		expect(stacked.backdropH).toBeCloseTo(899 / SIXTEEN_NINE, 0);
		expect(stacked.titleTop).toBeGreaterThan(stacked.heroTop);

		await page.setViewportSize({ width: 900, height: 800 });
		await expect(page.locator(".episode-billboard.has-art-aspect")).toHaveCount(1);
		const wide = await geometry(page);
		const billboard = await page.locator(".episode-billboard").boundingBox();
		expect(wide.flexDirection).not.toBe("column");
		expect(wide.backdropW).toBeCloseTo(900, 0);
		expect(wide.backdropH).toBeCloseTo(billboard!.height, 0);
		expect(wide.heroTop).toBeGreaterThan(billboard!.y - 1);
	});

	test("wide: a short title hugs the copy card instead of filling the 640px hero", async ({ page }) => {
		for (const width of [1100, 1400]) {
			await page.setViewportSize({ width, height: 800 });
			await openEpisode(page, { width: 1280, height: 720 });
			await page.locator(".episode-hero").evaluate((hero) => {
				const title = hero.querySelector(".episode-hero__title") as HTMLElement | null;
				if (title) {
					title.textContent = "Short";
				}
				for (const child of Array.from(hero.children)) {
					if (!child.classList.contains("episode-hero__title")) {
						(child as HTMLElement).style.display = "none";
					}
				}
			});
			const hero = await page.locator(".episode-hero").boundingBox();
			expect(hero, `${width}px: missing hero`).toBeTruthy();
			const full = 640 + width * 0.08;
			expect(hero!.width, `${width}px: hero still at full measure ${hero!.width} (full ${full})`).toBeLessThan(400);
			expect(hero!.width).toBeGreaterThan(80);
		}
	});

	test("from 900px the billboard is wide: copy overlays the backdrop", async ({ page }) => {
		await page.setViewportSize({ width: 1100, height: 800 });
		await openEpisode(page, { width: 600, height: 600 });
		const g = await geometry(page);
		const billboard = await page.locator(".episode-billboard").boundingBox();
		expect(g.backdropW).toBeCloseTo(1100, 0);
		expect(g.backdropH).toBeCloseTo(billboard!.height, 0);
		expect(g.heroTop).toBeGreaterThan(billboard!.y - 1);
		expect(g.flexDirection).not.toBe("column");
	});
});
