import { expect, test } from "@playwright/test";
import { blockUnfakedApi, fakeApi, firstId, openPending, rowFor, rows, secondId, signIn, stagedItem } from "./pending-submissions-fake";

/** The pending page as a recorded video (website #757): the video is under test-results (gitignored). */
test.use({ video: "on", viewport: { width: 1280, height: 720 } });

test.beforeEach(async ({ page }) => {
	await blockUnfakedApi(page);
});

test("curator tour: Add all high-confidence, then Resume and Add, on one page", async ({ page }) => {
	await signIn(page, ["Curator"]);
	await fakeApi(page, {
		lists: [
			[stagedItem(), stagedItem({ id: secondId, source: "Discovery", guess: { kind: "Episode", confidence: "High" }, scraped: { title: "High one", services: {} } })],
			[stagedItem()],
			[]
		],
		items: { [firstId]: stagedItem() },
		bulkBody: [{ stagedSubmissionId: secondId, outcome: "Committed", committed: true, skipped: false }]
	});
	await openPending(page);
	await expect(rows(page)).toHaveCount(2);
	await page.locator("#add-all-high").click();
	await page.locator("mat-dialog-container").getByRole("button", { name: "Yes" }).click();
	await expect(page.locator("#bulk-result")).toContainText("1 added.");
	await rowFor(page, firstId).getByRole("button", { name: "Resume" }).click();
	const dialog = page.locator("mat-dialog-container").filter({ has: page.getByRole("heading", { name: "Add submission" }) });
	await dialog.getByRole("button", { name: "Add" }).click();
	await expect(page.locator("#pending-empty")).toBeVisible();
});
