import { expect, Page, Route, test } from "@playwright/test";
import { catalogueE2eOrigin as appOrigin } from "./catalogue-origin";

/**
 * Discovery review subject suggestions (website #816, RPP #1984 / #1995, Api #431): real route, faked API, synthetic
 * data only. Remove answers an empty 202; the page then GETs the submission and binds that body.
 */
const SUBMISSION = "11111111-1111-4111-8111-111111111111";
const RESULT = "22222222-2222-4222-8222-222222222222";
const SUG = "33333333-3333-4333-8333-333333333333";

type Fake = { removeStatus?: number; canReview?: boolean };
type Sink = { gets: number; removes: string[] };

const json = (route: Route, body: unknown, status = 200) =>
	route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });

async function signIn(page: Page, roles: string[]) {
	await page.addInitScript((signedRoles) => {
		(globalThis as { __E2E_CURATOR__?: boolean }).__E2E_CURATOR__ = true;
		(globalThis as { __E2E_ROLES__?: string[] }).__E2E_ROLES__ = signedRoles;
	}, roles);
}

async function fakeApi(page: Page, fake: Fake = {}): Promise<Sink> {
	let suggestions: unknown[] = [{ id: SUG, subject: "Flat Earth", reason: "The show is about it.", matchedTerms: ["flat earth", "globe"] }];
	let status = "Pending";
	const sink: Sink = { gets: 0, removes: [] };
	const detail = () => ({
		id: SUBMISSION, status, etag: "e1", canReview: fake.canReview ?? true, submitterSubject: "ai-bot",
		submittedAt: "2026-10-11T10:00:00Z", submitterAcceptedResultIds: [RESULT], itemComments: [],
		reports: [{
			id: "r1", discoveryBegan: "2026-10-11T09:00:00Z", state: "PendingSupervisor",
			results: [{
				id: RESULT, urls: {}, episodeName: "Synthetic Episode", showName: "Synthetic Show", episodeDescription: "d",
				released: "2026-10-01T10:00:00Z", subjects: [], subjectMatches: [], enrichedTimeFromApple: false,
				enrichedUrlFromSpotify: false, matchingPodcasts: null, acceptProbability: 0.7, autoHidden: false,
				...(suggestions.length ? { subjectSuggestions: suggestions } : {})
			}]
		}],
		history: [{ at: "2026-10-11T10:00:00Z", action: "Submitted", actorSubject: "ai-bot" }]
	});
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
		if (path === `/discovery-submissions/${SUBMISSION}` && method === "GET") {
			sink.gets++;
			await json(route, detail());
			return;
		}
		if (path === `/discovery-submissions/${SUBMISSION}/subject-suggestions/${SUG}` && method === "DELETE") {
			sink.removes.push(SUG);
			const answer = fake.removeStatus ?? 202;
			if (answer === 202) {
				suggestions = [];
				await route.fulfill({ status: 202, body: "" });
			} else {
				status = "Applied";
				await json(route, { message: "not reviewable" }, answer);
			}
			return;
		}
		await json(route, {});
	});
	return sink;
}

const chip = (page: Page) => page.locator(".suggestion__chip");

test.describe("discovery subject suggestions", () => {
	test("a result with no subjects still shows the suggestion, and hover reveals the reason and matched terms", async ({ page }) => {
		await signIn(page, ["Supervisor"]);
		await fakeApi(page);
		await page.goto(`/discovery-submissions/${SUBMISSION}`);
		await expect(chip(page)).toHaveText("Flat Earth");
		await chip(page).hover();
		await expect(page.locator(".mat-mdc-tooltip")).toContainText("The show is about it. Matched: flat earth, globe");
	});

	test("Remove deletes the suggestion then GETs the submission and binds that body", async ({ page }) => {
		await signIn(page, ["Supervisor"]);
		const sink = await fakeApi(page);
		await page.goto(`/discovery-submissions/${SUBMISSION}`);
		await expect(chip(page)).toHaveCount(1);
		const before = sink.gets;
		await page.getByRole("button", { name: "Remove suggested subject Flat Earth" }).click();
		await expect(chip(page)).toHaveCount(0);
		expect(sink.removes).toEqual([SUG]);
		expect(sink.gets).toBeGreaterThan(before);
	});

	test("a 409 shows a clear message and the page re-reads the submission", async ({ page }) => {
		await signIn(page, ["Supervisor"]);
		const sink = await fakeApi(page, { removeStatus: 409 });
		await page.goto(`/discovery-submissions/${SUBMISSION}`);
		const before = sink.gets;
		await page.getByRole("button", { name: "Remove suggested subject Flat Earth" }).click();
		await expect(page.locator(".supervision-error")).toContainText("can no longer be changed");
		expect(sink.gets).toBeGreaterThan(before);
		await expect(page.getByRole("button", { name: "Remove suggested subject Flat Earth" })).toHaveCount(0);
	});

	test("a submitter who cannot review sees the suggestion without a remove control", async ({ page }) => {
		await signIn(page, ["SupervisedCurator"]);
		await fakeApi(page, { canReview: false });
		await page.goto(`/discovery-submissions/${SUBMISSION}`);
		await expect(chip(page)).toHaveCount(1);
		await expect(page.locator(".suggestion__remove")).toHaveCount(0);
	});
});
