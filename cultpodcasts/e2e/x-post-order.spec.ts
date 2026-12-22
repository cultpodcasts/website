import { expect, Page, Route, test } from "@playwright/test";
import { catalogueE2eOrigin as appOrigin } from "./catalogue-origin";

/**
 * X posting order admin page (website #815, RPP #1990): real route, faked API (the Worker proxy is a separate Api
 * ticket), synthetic ids only. PUT answers an empty 202 or a 400 `{ error }`; the page then GETs and binds that body.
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

/** `eligible` is the set the fake server accepts on PUT; anything else answers 400 naming the first offender. */
async function fakeApi(page: Page, stored: Entry[], eligible: string[]): Promise<Sink> {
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

const ids = (page: Page) => page.locator(".item-id");

test.describe("x post order", () => {
	test("an admin reorders with the buttons and saves; the page GETs and binds the stored order", async ({ page }) => {
		await signIn(page, ["Admin"]);
		const sink = await fakeApi(page, [{ id: A, kind: "Episode" }, { id: B, kind: "Film" }], [A, B, C]);
		await page.goto("/x-post-order");
		await expect(ids(page)).toHaveText([A, B]);
		await page.getByRole("button", { name: `Move ${A} down` }).click();
		await expect(page.locator("#dirty")).toBeVisible();
		const before = sink.gets;
		await page.locator("#save").click();
		await expect(page.locator("#dirty")).toHaveCount(0);
		expect(sink.puts).toEqual([{ items: [{ id: B, kind: "Film" }, { id: A, kind: "Episode" }] }]);
		expect(sink.gets).toBeGreaterThan(before);
		await expect(ids(page)).toHaveText([B, A]);
	});

	test("a stale entry gives a 400 with its message; Drop this entry then saves", async ({ page }) => {
		await signIn(page, ["Admin"]);
		const sink = await fakeApi(page, [{ id: A, kind: "Episode" }, { id: B, kind: "Film" }], [A]);
		await page.goto("/x-post-order");
		await page.getByRole("button", { name: `Move ${A} down` }).click();
		await page.locator("#save").click();
		await expect(page.locator("#save-error")).toContainText("not eligible");
		await expect(ids(page)).toHaveText([B, A]);
		await expect(page.locator(".order-row.is-rejected")).toHaveCount(1);
		await page.locator("#drop-rejected").click();
		await expect(ids(page)).toHaveText([A]);
		await page.locator("#save").click();
		await expect(page.locator("#dirty")).toHaveCount(0);
		expect(sink.puts.at(-1)).toEqual({ items: [{ id: A, kind: "Episode" }] });
	});

	test("an empty store shows the empty state; add by id then save", async ({ page }) => {
		await signIn(page, ["Admin"]);
		const sink = await fakeApi(page, [], [C]);
		await page.goto("/x-post-order");
		await expect(page.locator("#empty")).toBeVisible();
		await page.locator("#item-id").fill("not-a-guid");
		await expect(page.locator("#add-reason")).toContainText("GUID");
		await page.locator("#item-id").fill(C);
		await page.locator("#add-item").click();
		await expect(ids(page)).toHaveText([C]);
		await page.locator("#save").click();
		await expect(page.locator("#dirty")).toHaveCount(0);
		expect(sink.puts).toEqual([{ items: [{ id: C, kind: "Episode" }] }]);
	});

	test("a curator is sent to unauthorised and the order is never fetched", async ({ page }) => {
		await signIn(page, ["Curator"]);
		const sink = await fakeApi(page, [{ id: A, kind: "Episode" }], [A]);
		await page.goto("/x-post-order");
		await expect(page).toHaveURL(/\/unauthorised/);
		expect(sink.gets).toBe(0);
	});
});
