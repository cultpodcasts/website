import { expect, Page, Route, test } from "@playwright/test";
import { catalogueE2eOrigin as appOrigin } from "./catalogue-origin";

/**
 * "Is this a film?" on the Discovery page (website #887, RPP #2058): real route, faked API, synthetic data only.
 * Nothing is sent until Save, which carries the picked film as a `select` for that result, or "Keep as podcast"
 * (website #941) as a `continue`.
 */
const RESULT = "22222222-2222-4222-8222-222222222222";
const DOCUMENT = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const FILM = "33333333-3333-4333-8333-333333333333";

type Sink = { saves: unknown[]; searches: string[] };

const json = (route: Route, body: unknown, status = 200) =>
	route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });

async function fakeApi(page: Page, filmRoute: boolean): Promise<Sink> {
	const sink: Sink = { saves: [], searches: [] };
	await page.addInitScript(() => {
		(globalThis as { __E2E_CURATOR__?: boolean }).__E2E_CURATOR__ = true;
		(globalThis as { __E2E_ROLES__?: string[] }).__E2E_ROLES__ = ["Curator"];
	});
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
		if (path.startsWith("/discovery-curation/session")) {
			await json(route, { includedDocumentIds: [], pendingDocumentIds: [], selectedResultIds: [], votesByResultId: {}, presence: {}, rev: 1, updatedAt: "2026-12-18T10:00:00Z" });
			return;
		}
		if (path === "/discovery-curation/holds") {
			await json(route, { count: 0, holds: [] });
			return;
		}
		if (path === `/discovery-curation/${RESULT}/film-candidates`) {
			sink.searches.push(url.search);
			if (!filmRoute) {
				await json(route, {}, 404);
				return;
			}
			await json(route, {
				query: "", total: 1, carriesFilms: true,
				films: [{ id: FILM, name: "Synthetic Film", year: 2020, description: "About it", subjects: [], match: "strong" }]
			});
			return;
		}
		if (path === "/discovery-curation" && method === "GET") {
			await json(route, {
				ids: [DOCUMENT], hiddenCount: 0,
				results: [{
					id: RESULT, urls: { youtube: "https://www.youtube.com/watch?v=synthetic0001" }, episodeName: "Synthetic Episode", showName: "Synthetic Show", episodeDescription: "d",
					released: "2026-10-01T10:00:00Z", subjects: [], enrichedTimeFromApple: false,
					enrichedUrlFromSpotify: false, matchingPodcasts: null, acceptProbability: 0.7, autoHidden: false
				}]
			});
			return;
		}
		if (path === "/discovery-curation" && method === "POST") {
			sink.saves.push(request.postDataJSON());
			await json(route, { message: "stop here" }, 400);
			return;
		}
		await json(route, {});
	});
	return sink;
}

test.describe("discovery film panel", () => {
	test("a press picks the film, and only Save sends it", async ({ page }) => {
		const sink = await fakeApi(page, true);
		await page.goto("/discovery");
		await page.getByRole("button", { name: "Add to this film: Synthetic Film" }).click();
		await expect(page.getByText("Will be added to “Synthetic Film” when you Save. Only your Save includes this choice.")).toBeVisible();
		await expect(page.locator("discovery-item mat-card.selected")).toHaveCount(1);
		expect(sink.saves).toEqual([]);

		await page.getByRole("button", { name: /^Save/ }).click();
		await expect.poll(() => sink.saves.length).toBe(1);
		expect(sink.saves[0]).toEqual({
			ids: [DOCUMENT], resultIds: [RESULT],
			kindDecisions: { [RESULT]: "select" }, selectedKindKeys: { [RESULT]: `catalogue:film:${FILM}` }
		});
	});

	test("Keep as podcast is sent with Save as the continue choice", async ({ page }) => {
		const sink = await fakeApi(page, true);
		await page.goto("/discovery");
		await page.getByRole("button", { name: "Keep as podcast" }).click();
		await expect(page.getByText("Will be kept as a podcast when you Save. Only your Save includes this choice.")).toBeVisible();
		await expect(page.locator("discovery-item mat-card.selected")).toHaveCount(1);
		expect(sink.saves).toEqual([]);

		await page.getByRole("button", { name: /^Save/ }).click();
		await expect.poll(() => sink.saves.length).toBe(1);
		expect(sink.saves[0]).toEqual({ ids: [DOCUMENT], resultIds: [RESULT], kindDecisions: { [RESULT]: "continue" } });
	});

	test("while the route answers 404 the card is as before", async ({ page }) => {
		const sink = await fakeApi(page, false);
		await page.goto("/discovery");
		await expect(page.locator("discovery-item mat-card")).toHaveCount(1);
		await page.locator("discovery-item").scrollIntoViewIfNeeded();
		await expect.poll(() => sink.searches.length).toBe(1);
		await expect(page.getByText("Is this a film?")).toHaveCount(0);
	});
});
