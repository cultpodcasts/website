import { expect, Page, Route, test } from "@playwright/test";
import { catalogueE2eOrigin as appOrigin } from "./catalogue-origin";

/**
 * Elimination terms admin page (website #811, RPP #1975): real route, faked API, synthetic data only. Add and Remove
 * answer an empty 202; the page then GETs the list and binds that body. Admin only: a curator is sent away.
 */
type Fake = { terms: string[]; addStatus?: number };
type Sink = { lists: number; adds: unknown[]; removes: string[] };

const json = (route: Route, body: unknown, status = 200) =>
	route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });

async function signIn(page: Page, roles: string[]) {
	await page.addInitScript((signedRoles) => {
		(globalThis as { __E2E_CURATOR__?: boolean }).__E2E_CURATOR__ = true;
		(globalThis as { __E2E_ROLES__?: string[] }).__E2E_ROLES__ = signedRoles;
	}, roles);
}

async function fakeApi(page: Page, fake: Fake): Promise<Sink> {
	let terms = [...fake.terms];
	const sink: Sink = { lists: 0, adds: [], removes: [] };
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
		if (path === "/elimination-terms" && method === "GET") {
			sink.lists++;
			await json(route, { terms });
			return;
		}
		if (path === "/elimination-terms" && method === "POST") {
			const body = request.postDataJSON() as { term: string };
			sink.adds.push(body);
			const status = fake.addStatus ?? 202;
			if (status === 202) {
				terms = [...new Set([...terms, body.term.trim().toLowerCase()])].sort();
			} else {
				terms = [...terms, "added-by-someone-else"].sort();
			}
			await route.fulfill({ status, contentType: "application/json", body: status === 202 ? "" : "{}" });
			return;
		}
		if (path.startsWith("/elimination-terms/") && path.endsWith("/matches") && method === "GET") {
			await json(route, { term: "gamma ray", episodes: 3, tvShowEpisodes: 1, newsReports: 0 });
			return;
		}
		if (path.startsWith("/elimination-terms/") && method === "DELETE") {
			const term = decodeURIComponent(path.slice("/elimination-terms/".length));
			sink.removes.push(term);
			terms = terms.filter((t) => t !== term);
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

const rows = (page: Page) => page.locator(".term-text");

test.describe("elimination terms", () => {
	test("an admin sees the list and the note about what a term does", async ({ page }) => {
		await signIn(page, ["Admin"]);
		await fakeApi(page, { terms: ["alpha", "bible study"] });
		await page.goto("/elimination-terms");
		await expect(rows(page)).toHaveText(["alpha", "bible study"]);
		await expect(page.locator("#elimination-note")).toContainText("title or description contains the term");
		const heading = page.locator("h1.page-title");
		await expect(heading).toHaveCSS("font-family", /Instrument Serif/);
		await expect(heading).toHaveCSS("font-weight", "400");
	});

	test("Add shows why it is blocked, then posts the term and GETs the list again", async ({ page }) => {
		await signIn(page, ["Admin"]);
		const sink = await fakeApi(page, { terms: ["alpha"] });
		await page.goto("/elimination-terms");
		await expect(rows(page)).toHaveCount(1);
		const input = page.locator("#term-input");
		await input.fill("ab");
		await expect(page.locator("#add-reason")).toContainText("at least 3");
		await expect(page.locator("#add-term")).toHaveAttribute("aria-disabled", "true");
		await input.fill("ALPHA");
		await expect(page.locator("#add-reason")).toContainText("already in the list");
		await input.fill("Gamma Ray");
		await expect(page.locator("#add-reason")).toHaveCount(0);
		const before = sink.lists;
		await page.locator("#add-term").click();
		await expect(page.locator("mat-dialog-container")).toContainText("including inside longer words");
		await page.getByRole("button", { name: "Yes" }).click();
		await expect(rows(page)).toHaveText(["alpha", "gamma ray"]);
		expect(sink.adds).toEqual([{ term: "Gamma Ray" }]);
		expect(sink.lists).toBeGreaterThan(before);
	});

	test("Apply retroactively shows the match count in the confirm and sends the flag", async ({ page }) => {
		await signIn(page, ["Admin"]);
		const sink = await fakeApi(page, { terms: ["alpha"] });
		await page.goto("/elimination-terms");
		await expect(rows(page)).toHaveCount(1);
		const box = page.getByRole("checkbox", { name: /Apply retroactively/ });
		await expect(box).not.toBeChecked();
		await page.locator("#term-input").fill("Gamma Ray");
		await box.check();
		await page.locator("#add-term").click();
		await expect(page.locator("mat-dialog-container")).toContainText("3 podcast episodes, 1 TV episode and 0 news reports");
		await page.getByRole("button", { name: "Yes" }).click();
		await expect(rows(page)).toHaveText(["alpha", "gamma ray"]);
		expect(sink.adds).toEqual([{ term: "Gamma Ray", applyRetroactively: true }]);
		await expect(box).not.toBeChecked();
	});

	test("Remove asks first, then deletes the encoded term and GETs the list again", async ({ page }) => {
		await signIn(page, ["Admin"]);
		const sink = await fakeApi(page, { terms: ["alpha", "bible study"] });
		await page.goto("/elimination-terms");
		await page.getByRole("button", { name: "Remove bible study" }).click();
		await page.getByRole("button", { name: "Yes" }).click();
		await expect(rows(page)).toHaveText(["alpha"]);
		expect(sink.removes).toEqual(["bible study"]);
	});

	test("a 409 on Add shows an error and re-GETs the list", async ({ page }) => {
		await signIn(page, ["Admin"]);
		await fakeApi(page, { terms: ["alpha"], addStatus: 409 });
		await page.goto("/elimination-terms");
		await page.locator("#term-input").fill("gamma");
		await page.locator("#add-term").click();
		await page.getByRole("button", { name: "Yes" }).click();
		await expect(page.locator("simple-snack-bar, .mat-mdc-snack-bar-label").first()).toContainText("changed by someone else");
		await expect(rows(page)).toHaveText(["added-by-someone-else", "alpha"]);
	});

	test("a curator is sent to unauthorised and the list is never fetched", async ({ page }) => {
		await signIn(page, ["Curator"]);
		const sink = await fakeApi(page, { terms: ["alpha"] });
		await page.goto("/elimination-terms");
		await expect(page).toHaveURL(/\/unauthorised/);
		expect(sink.lists).toBe(0);
	});
});
