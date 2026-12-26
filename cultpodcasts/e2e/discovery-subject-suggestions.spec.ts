import { expect, Page, Route, test } from "@playwright/test";
import { catalogueE2eOrigin as appOrigin } from "./catalogue-origin";

/**
 * Discovery review subject suggestions (website #816, RPP #1984 / #1995, Api #431): real route, faked API, synthetic
 * data only. Remove answers an empty 202; the page then GETs the submission and binds that body.
 */
const SUBMISSION = "11111111-1111-4111-8111-111111111111";
const RESULT = "22222222-2222-4222-8222-222222222222";
const SUG = "33333333-3333-4333-8333-333333333333";

type Fake = { removeStatus?: number; canReview?: boolean; subjects?: string[] };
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
	let suggestions: unknown[] = (fake.subjects ?? ["Flat Earth"]).map((subject, index) => ({
		id: index === 0 ? SUG : `${SUG.slice(0, -1)}${index + 4}`, subject, reason: "The show is about it.", matchedTerms: ["flat earth", "globe"]
	}));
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

	// Website #857: the remove X sat below its label.
	for (const [name, width] of [["desktop", 1280], ["phone", 360]] as const) {
		test(`the remove X is centred with its label and evenly spaced, on ${name}`, async ({ page }) => {
			await page.setViewportSize({ width, height: 800 });
			await signIn(page, ["Supervisor"]);
			await fakeApi(page, {
				subjects: ["Cults", "Nuwaubian Nation", "A very long suggested subject name that has to wrap onto another line of chips", "NXIVM"]
			});
			await page.goto(`/discovery-submissions/${SUBMISSION}`);
			await expect(page.locator(".suggestion")).toHaveCount(4);
			await page.evaluate(() => document.fonts.ready);
			const chips = await page.locator(".suggestion").evaluateAll(elements => elements.map(element => {
				const label = element.querySelector(".suggestion__chip")!;
				const text = document.createRange();
				text.selectNodeContents(label);
				const textBox = text.getBoundingClientRect();
				const outer = element.getBoundingClientRect();
				const button = element.querySelector(".suggestion__remove")!.getBoundingClientRect();
				const icon = element.querySelector(".suggestion__remove mat-icon")!.getBoundingClientRect();
				const middle = (box: DOMRect) => box.top + box.height / 2;
				return {
					oneLine: textBox.height < 24,
					iconFromLabel: middle(icon) - middle(textBox),
					iconFromChip: middle(icon) - middle(outer),
					before: textBox.left - outer.left,
					between: icon.left - textBox.right,
					after: outer.right - icon.right,
					button: Math.min(button.width, button.height),
					overflows: outer.right > document.documentElement.clientWidth
				};
			}));
			for (const chip of chips) {
				expect(Math.abs(chip.iconFromChip)).toBeLessThanOrEqual(1);
				expect(chip.button).toBeGreaterThanOrEqual(24);
				expect(chip.overflows).toBe(false);
				if (chip.oneLine) {
					expect(Math.abs(chip.iconFromLabel)).toBeLessThanOrEqual(1);
					expect(Math.abs(chip.before - chip.after)).toBeLessThanOrEqual(2);
					expect(Math.abs(chip.before - chip.between)).toBeLessThanOrEqual(2);
				}
			}

			// Expanding shows the reason under the chip; the X must stay beside its label.
			for (let i = 0; i < 4; i++) {
				const suggestion = page.locator(".suggestion").nth(i);
				await suggestion.locator(".suggestion__chip").click();
				await expect(suggestion.locator(".suggestion__detail")).toBeVisible();
				const spacing = await suggestion.evaluate(element => {
					const label = element.querySelector(".suggestion__chip")!;
					const text = document.createRange();
					text.selectNodeContents(label);
					const icon = element.querySelector(".suggestion__remove mat-icon")!.getBoundingClientRect();
					const button = element.querySelector(".suggestion__remove")!.getBoundingClientRect();
					return {
						oneLine: text.getBoundingClientRect().height < 24,
						between: icon.left - text.getBoundingClientRect().right,
						columnGap: button.left - label.getBoundingClientRect().right
					};
				});
				expect(Math.abs(spacing.columnGap)).toBeLessThanOrEqual(1);
				if (spacing.oneLine) {
					expect(Math.abs(spacing.between - chips[i].between)).toBeLessThanOrEqual(2);
				}
			}
		});
	}

	test("a submitter who cannot review sees the suggestion without a remove control", async ({ page }) => {
		await signIn(page, ["SupervisedCurator"]);
		await fakeApi(page, { canReview: false });
		await page.goto(`/discovery-submissions/${SUBMISSION}`);
		await expect(chip(page)).toHaveCount(1);
		await expect(page.locator(".suggestion__remove")).toHaveCount(0);
	});
});

/** Website #822: a supervised agent drafts suggestions on /discovery; Save sends them and a 400 keeps them. */
test.describe("discovery subject suggestions on /discovery", () => {
	const DOC = "44444444-4444-4444-8444-444444444444";

	async function fakeDiscovery(page: Page): Promise<unknown[]> {
		const posts: unknown[] = [];
		const session: { selectedResultIds: string[]; rev: number } = { selectedResultIds: [], rev: 0 };
		const snapshot = () => ({
			includedDocumentIds: [DOC], pendingDocumentIds: [], votesByResultId: {}, presence: {},
			updatedAt: "2026-10-11T10:00:00Z", ...session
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
			if (path === "/discovery-curation/holds") {
				await json(route, { count: 0, holds: [] });
				return;
			}
			if (path.startsWith("/discovery-curation/session")) {
				if (path.endsWith("/vote")) {
					const vote = request.postDataJSON() as { resultId: string; selected: boolean };
					session.selectedResultIds = vote.selected ? [vote.resultId] : [];
					session.rev++;
				}
				await json(route, snapshot());
				return;
			}
			if (path === "/discovery-curation" && method === "GET") {
				await json(route, {
					ids: [DOC], hiddenCount: 0, awaitingReview: [],
					results: [{
						id: RESULT, urls: {}, episodeName: "Synthetic Episode", showName: "Synthetic Show", episodeDescription: "d",
						released: "2026-10-01T10:00:00Z", subjects: [], enrichedTimeFromApple: false, enrichedUrlFromSpotify: false,
						matchingPodcasts: null, acceptProbability: 0.7, autoHidden: false
					}]
				});
				return;
			}
			if (path === "/discovery-curation" && method === "POST") {
				posts.push(request.postDataJSON());
				if (posts.length === 1) {
					await json(route, { message: "reason must be 1000 characters or fewer" }, 400);
				} else {
					await json(route, { submissionId: SUBMISSION, status: "Pending" }, 202);
				}
				return;
			}
			await json(route, {});
		});
		return posts;
	}

	test("a supervised curator adds and removes suggestions; a 400 keeps them and the resend carries them", async ({ page }) => {
		await signIn(page, ["SupervisedCurator"]);
		const posts = await fakeDiscovery(page);
		await page.goto("/discovery");
		const card = page.locator(`mat-card[data-id="${RESULT}"]`);
		await card.getByText("Suggest a subject").click();
		for (const subject of ["Flat Earth", "Wrong One"]) {
			await card.getByLabel("Subject", { exact: true }).fill(subject);
			await card.getByLabel("Reason").fill("The show is about it.");
			await card.getByLabel("Matched terms").fill("flat earth, globe");
			await card.getByRole("button", { name: "Add suggestion" }).click();
		}
		await card.getByRole("button", { name: "Remove suggestion Wrong One" }).click();
		await expect(card).not.toHaveClass(/selected/);
		await card.getByText("Synthetic Episode").click();
		await expect(card).toHaveClass(/selected/);

		await page.locator(".curator-toolbar__save").click();
		await expect(page.locator("mat-dialog-container").getByRole("alert")).toContainText("1000 characters or fewer");
		await page.locator("mat-dialog-container").getByRole("button", { name: "Close" }).click();
		await expect(card.locator(".draft__subject")).toHaveText("Flat Earth");

		await page.locator(".curator-toolbar__save").click();
		// The 400's snackbar can still be on screen beside this one.
		await expect(page.locator("simple-snack-bar").filter({ hasText: "Submitted for review" })).toBeVisible();
		const expected = {
			ids: [DOC], resultIds: [RESULT],
			subjectSuggestions: [{ resultId: RESULT, subject: "Flat Earth", reason: "The show is about it.", matchedTerms: ["flat earth", "globe"] }]
		};
		expect(posts).toEqual([expected, expected]);
	});

	test("a full curator sees no suggestion form", async ({ page }) => {
		await signIn(page, ["Curator"]);
		await fakeDiscovery(page);
		await page.goto("/discovery");
		await expect(page.locator(`mat-card[data-id="${RESULT}"]`)).toBeVisible();
		await expect(page.getByText("Suggest a subject")).toHaveCount(0);
	});
});
