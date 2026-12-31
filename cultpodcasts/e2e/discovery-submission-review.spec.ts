import { expect, Page, test } from "@playwright/test";
import { blockUnfakedApi, json, signIn } from "./pending-submissions-fake";
import { catalogueE2eOrigin as appOrigin } from "./catalogue-origin";

/** Submission review page (`/discovery-review/{id}`): real routes and real HTTP interceptors, faked API, synthetic data. */
const id = (n: number) => `aaaaaaaa-0000-4000-8000-${String(n).padStart(12, "0")}`;

function result(n: number, over: Record<string, unknown> = {}) {
	return {
		id: id(n), urls: { youtube: "https://www.youtube.com/watch?v=abcdefghijk" }, episodeName: `Episode ${n}`,
		showName: `Show ${n}`, episodeDescription: "A synthetic description.", released: "2026-10-01T10:00:00Z",
		subjects: ["Scientology"], matchingPodcasts: null, acceptProbability: 0.7, ...over
	};
}

async function openReview(page: Page, results: ReturnType<typeof result>[]) {
	const detail = {
		id: "s1", status: "Pending", etag: "e1", canReview: true, submitterSubject: "ai-bot",
		submittedAt: "2026-10-11T10:00:00Z", submitterAcceptedResultIds: results.map(r => r.id), itemComments: [], history: [],
		reports: [{ id: "r1", discoveryBegan: "2026-10-11T09:00:00Z", state: "PendingSupervisor", results }]
	};
	await blockUnfakedApi(page);
	await signIn(page, ["Supervisor"]);
	await page.route("**/*", async route => {
		const url = route.request().url();
		if (url.startsWith(appOrigin)) {
			await route.continue();
		} else if (new URL(url).pathname === "/discovery-submissions/s1") {
			await json(route, detail);
		} else {
			await json(route, {});
		}
	});
	await page.goto("/discovery-review/s1");
}

const item = (page: Page, n: number) => page.locator(`.review-item[data-result-id="${id(n)}"]`);

test("a description that starts with a web address does not stop the cards after it, or the dialog, updating", async ({ page }) => {
	const errors: string[] = [];
	page.on("console", message => { if (message.type() === "error" && message.text().includes("TypeError")) errors.push(message.text()); });
	await openReview(page, [1, 2, 3, 4, 5, 6].map(n =>
		n === 3 ? result(n, { showDescription: "https://example.com/support the show" }) : result(n)));
	await expect(item(page, 3).locator(".showDescription")).toContainText("https://example.com/support the show");

	for (const n of [3, 6]) {
		await item(page, n).locator("mat-card-title").click();
		await expect(item(page, n)).toHaveAttribute("data-pick", "removed");
	}

	await item(page, 6).getByRole("button", { name: "Remove podcast" }).click();
	const dialog = page.locator("mat-dialog-container");
	await expect(dialog).toContainText("Remove podcast");
	await expect(dialog).toContainText('Remove "Show 6"?');
	expect(errors).toEqual([]);
});
