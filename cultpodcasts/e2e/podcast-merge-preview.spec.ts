import { expect, Page, Route, test } from "@playwright/test";
import { catalogueE2eOrigin as appOrigin } from "./catalogue-origin";

/**
 * Podcast merge preview (website #829, RPP #1921): real podcast page, faked API, synthetic data only. Admin only and
 * read only: the dialog asks `GET /podcast/{target}/merge-preview?sourceId=` and writes nothing.
 */
const keep = "3f2504e0-4f89-41d3-9a0c-0305e82c3301";
const other = "3f2504e0-4f89-41d3-9a0c-0305e82c3302";

const json = (route: Route, body: unknown, status = 200) =>
	route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });

async function signIn(page: Page, roles: string[]) {
	await page.addInitScript((signedRoles) => {
		(globalThis as { __E2E_CURATOR__?: boolean }).__E2E_CURATOR__ = true;
		(globalThis as { __E2E_ROLES__?: string[] }).__E2E_ROLES__ = signedRoles;
	}, roles);
}

async function fakeApi(page: Page): Promise<{ previews: string[]; writes: string[] }> {
	const sink = { previews: [] as string[], writes: [] as string[] };
	await page.route("**/*", async (route) => {
		const request = route.request();
		if (request.url().startsWith(appOrigin)) {
			await route.continue();
			return;
		}
		const url = new URL(request.url());
		const path = url.pathname;
		const method = request.method();
		if (method === "OPTIONS") {
			await route.fulfill({ status: 204 });
			return;
		}
		if (path.endsWith("/search") && method === "POST") {
			await json(route, { "@odata.count": 1, value: [{ id: keep, episodeTitle: "Synthetic part", podcastName: "Synthetic Show", release: "2026-12-01T00:00:00Z", subjects: [] }] });
			return;
		}
		if (method !== "GET") {
			sink.writes.push(`${method} ${path}`);
		}
		if (path === "/podcast/Synthetic%20Show") {
			await json(route, { id: keep, name: "Synthetic Show" });
			return;
		}
		if (path === `/podcast/${other}`) {
			await json(route, { id: other, name: "Synthetic Show Again" });
			return;
		}
		if (path === `/podcast/${keep}/merge-preview`) {
			sink.previews.push(url.searchParams.get("sourceId") ?? "");
			await json(route, {
				targetPodcastId: keep, targetPodcastName: "Synthetic Show",
				sourcePodcastId: other, sourcePodcastName: "Synthetic Show Again",
				episodes: [{ episodeId: "1", title: "Clashing part", release: "2026-12-02T10:00:00Z", action: "Conflict", reason: "SeveralMatches", hasPostState: true }],
				differences: [{ field: "publisher", source: "Synthetic B", target: "Synthetic A" }]
			});
			return;
		}
		await json(route, {});
	});
	return sink;
}

test.describe("podcast merge preview", () => {
	test("an admin previews merging another podcast into the page's one, and nothing is written", async ({ page }) => {
		await signIn(page, ["Admin"]);
		const sink = await fakeApi(page);
		await page.goto("/podcast/Synthetic%20Show");
		await page.locator("#sort").click();
		await page.locator("#merge-preview").click();
		const dialog = page.locator("mat-dialog-container");
		await dialog.getByRole("textbox", { name: "Podcast to merge in" }).or(dialog.getByRole("combobox", { name: "Podcast to merge in" })).fill(other);
		await dialog.getByRole("button", { name: "Preview" }).click();
		await expect(dialog.locator(".group[data-action='Conflict']")).toContainText("Several episodes match it.");
		await expect(dialog.locator(".differences")).toContainText("publisher");
		expect(sink.previews).toEqual([other]);
		expect(sink.writes).toEqual([]);
	});

	test("a curator is not offered the merge preview", async ({ page }) => {
		await signIn(page, ["Curator"]);
		await fakeApi(page);
		await page.goto("/podcast/Synthetic%20Show");
		await page.locator("#sort").click();
		await expect(page.locator("#edit")).toBeVisible();
		await expect(page.locator("#merge-preview")).toHaveCount(0);
	});
});
