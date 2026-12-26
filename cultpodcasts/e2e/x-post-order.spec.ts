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
