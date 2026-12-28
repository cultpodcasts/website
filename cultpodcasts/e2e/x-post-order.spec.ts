import { expect, Page, Route, test } from "@playwright/test";
import { catalogueE2eOrigin as appOrigin } from "./catalogue-origin";

/**
 * X posting order admin page (website #815 / #827, RPP #2009): real route, faked API, synthetic data only. The page
 * reads the eligible queue and the stored order; PUT answers an empty 202 or a 400 `{ error }`, then it GETs again.
 */
const A = "3f2504e0-4f89-41d3-9a0c-0305e82c3301";
const B = "3f2504e0-4f89-41d3-9a0c-0305e82c3302";
const C = "3f2504e0-4f89-41d3-9a0c-0305e82c3303";
type Entry = { id: string; kind: string };
type Sink = { gets: number; puts: { items: Entry[] }[] };

const json = (route: Route, body: unknown, status = 200) =>
	route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });

async function signIn(page: Page, roles: string[]) {
	await page.addInitScript((signedRoles) => {
		(globalThis as { __E2E_CURATOR__?: boolean }).__E2E_CURATOR__ = true;
		(globalThis as { __E2E_ROLES__?: string[] }).__E2E_ROLES__ = signedRoles;
	}, roles);
}

const queueItem = (e: Entry, i: number) => ({
	...e, title: `Title ${e.id.slice(-1)}`, parentName: "Synthetic show", release: "2026-12-20T10:00:00Z",
	reason: "Release", fitsTodaysBudget: i === 0
});

/** `eligible` is the set the fake server accepts on PUT; anything else answers 400 naming the first offender. */
async function fakeApi(page: Page, stored: Entry[], eligible: string[], queue: Entry[] = stored): Promise<Sink> {
	let order = [...stored];
	const sink: Sink = { gets: 0, puts: [] };
	await page.route("**/*", async (route) => {
		const request = route.request();
		if (request.url().startsWith(appOrigin)) {
			await route.continue();
			return;
		}
		const path = new URL(request.url()).pathname;
		const method = request.method();
		if (method === "OPTIONS") {
			await route.fulfill({ status: 204 });
			return;
		}
		if (path === "/x-post-queue" && method === "GET") {
			await json(route, { items: queue.map(queueItem) });
			return;
		}
		if (path === "/x-post-order" && method === "GET") {
			sink.gets++;
			await json(route, { items: order.map((e, rank) => ({ ...e, rank })) });
			return;
		}
		if (path === "/x-post-order" && method === "PUT") {
			const body = request.postDataJSON() as { items: Entry[] };
			sink.puts.push(body);
			const bad = body.items.find((e) => !eligible.includes(e.id));
			if (bad) {
				await json(route, { error: `Item '${bad.id}' is not eligible for an X post.` }, 400);
				return;
			}
			order = body.items;
			await route.fulfill({ status: 202, body: "" });
			return;
		}
		if (method === "GET" && path === "/discovery-info") {
			await json(route, { documentCount: 0 });
			return;
		}
		await json(route, {});
	});
	return sink;
}

const rowIds = (page: Page) => page.locator(".order-row").evaluateAll((rows) => rows.map((r) => r.getAttribute("data-id")));
const queue: Entry[] = [{ id: A, kind: "Episode" }, { id: B, kind: "Film" }];

test.describe("x post order", () => {
	test("the default order is listed; reordering and saving stores it, then Clear order returns to the default", async ({ page }) => {
		await signIn(page, ["Admin"]);
		const sink = await fakeApi(page, [], [A, B], queue);
		await page.goto("/x-post-order");
		await expect(page.locator("#order-mode")).toHaveText("Default order");
		await expect(page.locator(".order-row").first()).toContainText("Title 1");
		const heading = page.locator("h1.page-title");
		await expect(heading).toHaveCSS("font-family", /Instrument Serif/);
		await expect(heading).toHaveCSS("font-weight", "400");
		await expect(page.locator(".budget")).toHaveCount(2);
		await page.getByRole("button", { name: "Move Title 1 down" }).click();
		const before = sink.gets;
		await page.locator("#save").click();
		await expect(page.locator("#order-mode")).toHaveText("Saved order");
		expect(sink.puts).toEqual([{ items: [{ id: B, kind: "Film" }, { id: A, kind: "Episode" }] }]);
		expect(sink.gets).toBeGreaterThan(before);
		expect(await rowIds(page)).toEqual([B, A]);
		await expect(page.locator(".budget")).toHaveCount(0);

		await page.locator("#clear").click();
		await page.locator("mat-dialog-container").getByRole("button", { name: /ok|yes|confirm/i }).click();
		await expect(page.locator("#order-mode")).toHaveText("Default order");
		expect(sink.puts.at(-1)).toEqual({ items: [] });
		expect(await rowIds(page)).toEqual([A, B]);
	});

	test("the drag handle and the keyboard both reorder", async ({ page }) => {
		await signIn(page, ["Admin"]);
		await fakeApi(page, [], [A, B], queue);
		await page.goto("/x-post-order");
		await expect(page.locator(".order-row")).toHaveCount(2);
		const from = (await page.locator(".drag-handle").nth(1).boundingBox())!;
		const to = (await page.locator(".order-row").first().boundingBox())!;
		await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
		await page.mouse.down();
		await page.mouse.move(from.x + from.width / 2, to.y + 4, { steps: 12 });
		await page.mouse.up();
		await expect.poll(() => rowIds(page)).toEqual([B, A]);
		await page.getByRole("button", { name: "Move Title 2 down" }).press("Enter");
		await expect.poll(() => rowIds(page)).toEqual([A, B]);
	});

	test("an item that stopped being eligible gives a 400 with its message; Drop this entry then saves", async ({ page }) => {
		await signIn(page, ["Admin"]);
		const sink = await fakeApi(page, [], [A], queue);
		await page.goto("/x-post-order");
		await page.getByRole("button", { name: "Move Title 1 down" }).click();
		await page.locator("#save").click();
		await expect(page.locator("#save-error")).toContainText("not eligible");
		await expect(page.locator(".order-row.is-rejected")).toHaveCount(1);
		await page.locator("#drop-rejected").click();
		await page.locator("#save").click();
		await expect(page.locator("#dirty")).toHaveCount(0);
		expect(sink.puts.at(-1)).toEqual({ items: [{ id: A, kind: "Episode" }] });
	});

	test("a curator is sent to unauthorised and the order is never fetched", async ({ page }) => {
		await signIn(page, ["Curator"]);
		const sink = await fakeApi(page, [{ id: A, kind: "Episode" }], [A]);
		await page.goto("/x-post-order");
		await expect(page).toHaveURL(/\/unauthorised/);
		expect(sink.gets).toBe(0);
	});
});

const pixel = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M/wHwAF/gL+3MxZ5wAAAABJRU5ErkJggg==", "base64");

/** Website #903: the row controls must not squeeze the title, and the column is centred like the public pages. */
test.describe("x post order layout", () => {
	for (const width of [320, 375, 800, 1280]) {
		test(`at ${width}px the title has most of the row and nothing overflows`, async ({ page }) => {
			await page.setViewportSize({ width, height: 900 });
			await signIn(page, ["Admin"]);
			await fakeApi(page, [], [A, B, C], [...queue, { id: C, kind: "Episode" }]);
			await page.route("**/search", (route) => json(route, {
				value: [A, B].map((id) => ({ id, episodeTitle: "Title", podcastName: "Synthetic show", image: "https://i.ytimg.com/vi/synthetic0001/hqdefault.jpg" }))
			}));
			await page.route("https://i.ytimg.com/**", (route) => route.fulfill({ contentType: "image/png", body: pixel }));
			await page.route("**/x-post-queue", (route) => json(route, {
				items: [A, B, C].map((id, i) => ({
					...queueItem({ id, kind: "Episode" }, i), reason: i === 0 ? "Hero" : "Release",
					title: "A synthetic episode title that is long enough to need wrapping when its column is narrow"
				}))
			}));
			await page.goto("/x-post-order");
			await expect(page.locator(".order-row")).toHaveCount(3);
			await expect(page.locator(".thumb")).toHaveCount(2);
			for (const row of await page.locator(".order-row").all()) {
				const rowBox = (await row.boundingBox())!;
				const titleBox = (await row.locator(".item").boundingBox())!;
				expect(titleBox.width / rowBox.width).toBeGreaterThan(width < 600 ? 0.85 : 0.55);
				const metaBox = (await row.locator(".row-meta").boundingBox())!;
				expect(metaBox.y).toBeGreaterThanOrEqual(titleBox.y + titleBox.height - 0.5);
				for (const control of await row.locator(".thumb, .row-meta button, .row-actions button").all()) {
					const box = (await control.boundingBox())!;
					expect(box.x + box.width).toBeLessThanOrEqual(rowBox.x + rowBox.width + 0.5);
				}
			}
			expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
			const column = (await page.locator(".order-page").boundingBox())!;
			const viewport = await page.evaluate(() => document.documentElement.clientWidth);
			expect(Math.abs(column.x - (viewport - column.x - column.width))).toBeLessThan(2);
		});
	}
});
