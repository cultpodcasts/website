import { expect, Page, test } from "@playwright/test";
import { stagedConflictMessage, submitUrlUrls } from "../src/app/submit-url-contract";
import { blockUnfakedApi, fakeApi, firstId, json, openPending, rowFor, rows, secondId, signIn, stagedItem, thirdId, youTubeUrl } from "./pending-submissions-fake";

/**
 * Pending submissions page (website #757, RPP #1211 S14): `/pending` lists every staged item still waiting, Resume opens
 * the S13 Add dialog, Discard takes an optional reason, a Submitter sees only their own, a supervisor approves or returns an
 * item awaiting review, and "Add all high-confidence" confirms then shows one outcome per item. Real routes, faked API,
 * synthetic data only. With the server flag off the list answers 404 and the page shows an empty list.
 */
test.beforeEach(async ({ page }) => {
	await blockUnfakedApi(page);
});

test.describe("pending list", () => {
	test("lists each waiting item with its URL, guess, source, created and expires in UK time; committed items never show", async ({ page }) => {
		await signIn(page, ["Curator"]);
		await fakeApi(page, {
			lists: [[
				stagedItem(),
				stagedItem({ id: secondId, source: "Discovery", guess: { kind: "Film", confidence: "High" }, createdAt: "2026-07-01T10:00:00Z", expiresAt: "2026-07-15T10:00:00Z", scraped: { title: "Second", services: {} } }),
				stagedItem({ id: thirdId, state: "Committed" })
			]]
		});
		await openPending(page);
		await expect(rows(page)).toHaveCount(2);
		const first = rowFor(page, firstId);
		await expect(first).toContainText("News report · Medium");
		await expect(first).toContainText("Website");
		await expect(first).toContainText("Created 16 Dec 2026 10:00");
		await expect(first).toContainText("Expires 30 Dec 2026 10:00");
		await expect(first.locator(".pending-row__url a")).toHaveAttribute("href", youTubeUrl);
		const second = rowFor(page, secondId);
		await expect(second).toContainText("Discovery");
		await expect(second).toContainText("Created 1 Jul 2026 11:00");
		await expect(second.getByRole("button", { name: "Resume" })).toBeVisible();
		await expect(second.getByRole("button", { name: "Discard" })).toBeVisible();
		await expect(rowFor(page, thirdId)).toHaveCount(0);
	});

	test("with the server flag off the list answers 404 and the page shows an empty list, not an error", async ({ page }) => {
		await signIn(page, ["Curator"]);
		await fakeApi(page, { listStatus: 404 });
		await openPending(page);
		await expect(page.locator("#pending-empty")).toBeVisible();
		await expect(page.locator("#load-error")).toHaveCount(0);
		await expect(rows(page)).toHaveCount(0);
	});

	test("a Curator reaches the page from the Curate menu", async ({ page }) => {
		await signIn(page, ["Curator"]);
		await fakeApi(page, { lists: [[stagedItem()]] });
		await page.goto("/content/privacy-policy");
		await page.locator("#avatar").click();
		await page.getByRole("menuitem", { name: "Curate" }).click();
		await page.getByRole("menuitem", { name: "Pending submissions" }).click();
		await expect(page).toHaveURL(/\/pending$/);
		await expect(rows(page)).toHaveCount(1);
	});

	test("an Admin reaches the page from the Admin menu", async ({ page }) => {
		await signIn(page, ["Admin"]);
		await fakeApi(page, { lists: [[stagedItem()]] });
		await page.goto("/content/privacy-policy");
		await page.locator("#avatar").click();
		await page.getByRole("menuitem", { name: "Admin" }).click();
		await page.getByRole("menuitem", { name: "Pending submissions" }).click();
		await expect(page).toHaveURL(/\/pending$/);
		await expect(rows(page)).toHaveCount(1);
	});
});

test.describe("resume and discard", () => {
	test("Resume opens the Add dialog on that item, Add commits it, and the list is fetched again without it", async ({ page }) => {
		await signIn(page, ["Curator"]);
		const sink = await fakeApi(page, {
			lists: [[stagedItem()], []],
			items: { [firstId]: stagedItem({ guess: { kind: "NewsReport", confidence: "High", reasons: ["The channel publishes news"] } }) }
		});
		await openPending(page);
		await rowFor(page, firstId).getByRole("button", { name: "Resume" }).click();
		const dialog = page.locator("mat-dialog-container").filter({ has: page.getByRole("heading", { name: "Add submission" }) });
		await expect(dialog.getByRole("textbox", { name: "Title" })).toHaveValue("Synthetic report");
		await dialog.getByRole("button", { name: "Add" }).click();
		await expect.poll(() => sink.commits.length).toBe(1);
		expect(sink.commits[0].ifMatch).toBe("\"etag-1\"");
		await expect(page.getByText("News report added.")).toBeVisible();
		await expect(page.locator("#pending-empty")).toBeVisible();
		expect(sink.lists).toBe(2);
	});

	test("closing the Add dialog keeps the item listed", async ({ page }) => {
		await signIn(page, ["Curator"]);
		const sink = await fakeApi(page, { lists: [[stagedItem()]], items: { [firstId]: stagedItem() } });
		await openPending(page);
		await rowFor(page, firstId).getByRole("button", { name: "Resume" }).click();
		const dialog = page.locator("mat-dialog-container").filter({ has: page.getByRole("heading", { name: "Add submission" }) });
		await dialog.getByRole("button", { name: "Close" }).click();
		await expect(rows(page)).toHaveCount(1);
		expect(sink.commits).toEqual([]);
		expect(sink.discards).toEqual([]);
	});

	test("Discard takes an optional reason, discards, and the list is fetched again", async ({ page }) => {
		await signIn(page, ["Curator"]);
		const sink = await fakeApi(page, { lists: [[stagedItem(), stagedItem({ id: secondId })], [stagedItem({ id: secondId })]] });
		await openPending(page);
		const row = rowFor(page, firstId);
		await row.getByRole("button", { name: "Discard" }).click();
		await expect(row.getByRole("button", { name: "Confirm discard" })).toBeEnabled();
		await row.getByRole("textbox", { name: "Discard reason" }).fill("Not a cult");
		await row.getByRole("button", { name: "Confirm discard" }).click();
		await expect.poll(() => sink.discards.length).toBe(1);
		expect(sink.discards[0]).toEqual({ id: firstId, body: { reason: "Not a cult" } });
		await expect(page.getByText("Discarded.")).toBeVisible();
		await expect(rows(page)).toHaveCount(1);
		await expect(rowFor(page, firstId)).toHaveCount(0);
		expect(sink.lists).toBe(2);
	});
});

test.describe("duplicate staged link", () => {
	async function drop(page: Page, url: string) {
		await page.goto("/content/privacy-policy");
		await expect(page.locator("#body")).toBeVisible();
		await page.evaluate((dropped) => {
			const transfer = new DataTransfer();
			transfer.setData("text/uri-list", dropped);
			transfer.setData("text/plain", dropped);
			document.querySelector("#body")!.dispatchEvent(new DragEvent("drop", { dataTransfer: transfer, bubbles: true, cancelable: true }));
		}, url);
	}

	test("a Curator who drops a link that is already staged gets the same item in the Add dialog (the repeat answers the same acknowledgement)", async ({ page }) => {
		await signIn(page, ["Curator"]);
		const sink = await fakeApi(page, { items: { [firstId]: stagedItem() } });
		await drop(page, youTubeUrl);
		const dialog = page.locator("mat-dialog-container").filter({ has: page.getByRole("heading", { name: "Add submission" }) });
		await expect(dialog.getByRole("textbox", { name: "Title" })).toHaveValue("Synthetic report");
		expect(sink.gets).toEqual([firstId]);
		expect(sink.writes).toEqual(["POST /submit"]);
	});

	test("a Submitter whose link another submitter staged is told it is already awaiting review", async ({ page }) => {
		await signIn(page, ["Submitter"]);
		const sink = await fakeApi(page, { submit: { status: 409, body: stagedConflictMessage } });
		await drop(page, submitUrlUrls.alreadyStaged);
		await expect(page.getByText("This link is already awaiting review.")).toBeVisible();
		expect(sink.gets).toEqual([]);
	});
});

test.describe("Submitter column (RPP #1867, website #784)", () => {
	const submittedBy = { subject: "auth0|synthetic-subject", permission: "curate:supervised" };

	test("a Curator sees the submitter subject with the permission beside it", async ({ page }) => {
		await signIn(page, ["Curator"]);
		await fakeApi(page, { lists: [[stagedItem({ submittedBy })]] });
		await openPending(page);
		const heading = page.locator("h1.page-title");
		await expect(heading).toHaveCSS("font-family", /Instrument Serif/);
		await expect(heading).toHaveCSS("font-weight", "400");
		const line = rowFor(page, firstId).locator(".pending-row__submitter");
		await expect(line).toContainText("Submitter:");
		await expect(line.locator(".submitter-subject")).toHaveText("auth0|synthetic-subject");
		await expect(line.locator(".submitter-permission")).toHaveText("(Supervised curator)");
	});

	test("a Supervisor sees the submitter line", async ({ page }) => {
		await signIn(page, ["Supervisor"]);
		await fakeApi(page, { lists: [[stagedItem({ state: "AwaitingSupervisorReview", submittedBy })]] });
		await openPending(page);
		await expect(rowFor(page, firstId).locator(".submitter-subject")).toHaveText("auth0|synthetic-subject");
	});

	test("a Submitter-only caller never sees the submitter line (the API omits the field for them)", async ({ page }) => {
		await signIn(page, ["Submitter"]);
		await fakeApi(page, { lists: [[stagedItem()]] });
		await openPending(page);
		await expect(rows(page)).toHaveCount(1);
		await expect(page.locator(".pending-row__submitter")).toHaveCount(0);
	});

	test("a Curator tolerates an item without submittedBy: the line reads Unknown", async ({ page }) => {
		await signIn(page, ["Curator"]);
		await fakeApi(page, { lists: [[stagedItem()]] });
		await openPending(page);
		await expect(rowFor(page, firstId).locator(".submitter-subject")).toHaveText("Unknown");
	});
});

test.describe("Submitter view", () => {
	test("a Submitter sees only their own items, can Discard but not Resume, and has no bulk control", async ({ page }) => {
		await signIn(page, ["Submitter"]);
		const sink = await fakeApi(page, {
			lists: [[stagedItem({ source: "Discovery", guess: { kind: "Episode", confidence: "High" } })], []]
		});
		await openPending(page);
		await expect(page.getByRole("heading", { name: "My pending submissions" })).toBeVisible();
		const row = rowFor(page, firstId);
		await expect(row.getByRole("button", { name: "Resume" })).toHaveCount(0);
		await expect(page.locator("#add-all-high")).toHaveCount(0);
		await row.getByRole("button", { name: "Discard" }).click();
		await row.getByRole("textbox", { name: "Discard reason" }).fill("Sent by mistake");
		await row.getByRole("button", { name: "Confirm discard" }).click();
		await expect.poll(() => sink.discards.length).toBe(1);
		await expect(page.locator("#pending-empty")).toContainText("nothing waiting");
	});

	test("a Submitter has a top-level Pending submissions entry in the profile menu", async ({ page }) => {
		await signIn(page, ["Submitter"]);
		await fakeApi(page, { lists: [[]] });
		await page.goto("/content/privacy-policy");
		await page.locator("#avatar").click();
		await page.getByRole("menuitem", { name: "Pending submissions" }).click();
		await expect(page).toHaveURL(/\/pending$/);
	});

	test("a staged submit by a Submitter says it was submitted for review, with no Add dialog", async ({ page }) => {
		await signIn(page, ["Submitter"]);
		await fakeApi(page, {});
		await page.goto("/content/privacy-policy");
		await expect(page.locator("#body")).toBeVisible();
		await page.evaluate((dropped) => {
			const transfer = new DataTransfer();
			transfer.setData("text/uri-list", dropped);
			transfer.setData("text/plain", dropped);
			document.querySelector("#body")!.dispatchEvent(new DragEvent("drop", { dataTransfer: transfer, bubbles: true, cancelable: true }));
		}, youTubeUrl);
		await expect(page.getByText("Submitted for review.")).toBeVisible();
		await expect(page.getByRole("heading", { name: "Add submission" })).toHaveCount(0);
	});
});

test.describe("supervisor review", () => {
	const awaiting = () => stagedItem({ state: "AwaitingSupervisorReview", etag: "\"etag-7\"" });

	test("a supervisor approves an item awaiting review with its ETag, and the list is fetched again", async ({ page }) => {
		await signIn(page, ["Supervisor"]);
		const sink = await fakeApi(page, { lists: [[awaiting()], []] });
		await openPending(page);
		const row = rowFor(page, firstId);
		await expect(row).toContainText("Awaiting supervisor review");
		await expect(row.getByRole("button", { name: "Resume" })).toHaveCount(0);
		await row.getByRole("button", { name: "Approve" }).click();
		await expect.poll(() => sink.approvals.length).toBe(1);
		expect(sink.approvals[0]).toEqual({ id: firstId, ifMatch: "\"etag-7\"" });
		await expect(page.getByText("Approved and added.")).toBeVisible();
		await expect(page.locator("#pending-empty")).toBeVisible();
		expect(sink.lists).toBe(2);
	});

	test("a supervisor returns an item with a reason, and it comes back as pending with the reason shown", async ({ page }) => {
		await signIn(page, ["Supervisor"]);
		const sink = await fakeApi(page, {
			lists: [[awaiting()], [stagedItem({ returns: [{ returnedAt: "2026-12-17T09:00:00Z", reason: "Wrong show" }] })]]
		});
		await openPending(page);
		const row = rowFor(page, firstId);
		await row.getByRole("button", { name: "Return" }).click();
		await expect(row.getByRole("button", { name: "Confirm return" })).toBeDisabled();
		await row.getByRole("textbox", { name: "Return reason" }).fill("Wrong show");
		await row.getByRole("button", { name: "Confirm return" }).click();
		await expect.poll(() => sink.returns.length).toBe(1);
		expect(sink.returns[0]).toEqual({ id: firstId, body: { reason: "Wrong show" }, ifMatch: "\"etag-7\"" });
		await expect(page.getByText("Returned to the submitter.")).toBeVisible();
		await expect(rowFor(page, firstId)).toContainText("Returned by a supervisor: Wrong show");
	});
});

test.describe("Add all high-confidence", () => {
	const high = (id: string, title: string) => stagedItem({ id, source: "Discovery", guess: { kind: "Episode", confidence: "High" }, scraped: { title, services: {} } });
	const medium = stagedItem({ id: thirdId, source: "Discovery", guess: { kind: "Episode", confidence: "Medium" }, scraped: { title: "Medium one", services: {} } });

	test("confirms first, runs once, shows one outcome per item, and Medium stays listed", async ({ page }) => {
		await signIn(page, ["Curator"]);
		const sink = await fakeApi(page, {
			lists: [[high(firstId, "High one"), high(secondId, "High two"), medium], [medium, high(secondId, "High two")]],
			bulkBody: [
				{ stagedSubmissionId: firstId, outcome: "Committed", committed: true, skipped: false },
				{ stagedSubmissionId: secondId, committed: false, skipped: true, reason: "The parent is not settled." }
			]
		});
		await openPending(page);
		const button = page.locator("#add-all-high");
		await expect(button).toContainText("Add all high-confidence (2)");
		await button.click();
		const confirm = page.locator("mat-dialog-container").filter({ hasText: "Add 2 high-confidence discovery items" });
		await expect(confirm).toContainText("Medium and Low confidence items stay listed");
		await confirm.getByRole("button", { name: "No" }).click();
		await expect(confirm).toHaveCount(0);
		expect(sink.bulk).toBe(0);
		await button.click();
		await page.locator("mat-dialog-container").filter({ hasText: "Add 2 high-confidence discovery items" }).getByRole("button", { name: "Yes" }).click();
		await expect.poll(() => sink.bulk).toBe(1);
		const result = page.locator("#bulk-result");
		await expect(result).toContainText("1 added, 1 left staged.");
		await expect(result.locator("li[data-bulk-status='Added']")).toContainText("High one");
		await expect(result.locator("li[data-bulk-status='Left staged']")).toContainText("The parent is not settled.");
		await expect(rowFor(page, thirdId)).toBeVisible();
		await expect(rowFor(page, firstId)).toHaveCount(0);
		expect(sink.lists).toBe(2);
	});

	test("is not offered to a SupervisedCurator, whose Add only goes to review", async ({ page }) => {
		await signIn(page, ["SupervisedCurator", "Curator"]);
		await fakeApi(page, { lists: [[high(firstId, "High one")]] });
		await openPending(page);
		await expect(rows(page)).toHaveCount(1);
		await expect(page.locator("#add-all-high")).toHaveCount(0);
	});
});

const previewAnswer = {
	outcome: "NewItem", readable: true, title: "Synthetic preview title", publisher: "Synthetic publisher",
	contentKind: "NewsReport", submitWouldAddLink: false, needsAnswers: []
};

test.describe("signed-out queue", () => {
	test("a Curator promotes a signed-out link; the Add dialog opens and both lists are fetched again", async ({ page }) => {
		await signIn(page, ["Curator"]);
		const sink = await fakeApi(page, { lists: [[], [stagedItem()]], items: { [firstId]: stagedItem() } });
		let queue = [{ id: 7, url: youTubeUrl, createdAt: "2026-12-20T10:11:12.000Z" }];
		await page.route("**/signed-out-submissions**", async (route) => {
			const method = route.request().method();
			if (method === "OPTIONS") {
				await route.fulfill({ status: 204 });
				return;
			}
			if (route.request().url().endsWith("/promote/preview")) {
				await json(route, previewAnswer);
				return;
			}
			if (method === "POST") {
				queue = [];
				await json(route, { outcome: "Staged", staged: { id: firstId, kind: "NewsReport", confidence: "Medium" } });
				return;
			}
			await json(route, { submissions: queue, hasMore: false });
		});
		await openPending(page);
		await expect(page.locator(".signed-out-row")).toContainText("Synthetic preview title");
		await page.getByRole("button", { name: `Promote to pending: ${youTubeUrl}` }).click();
		const dialog = page.locator("mat-dialog-container").filter({ has: page.getByRole("heading", { name: "Add submission" }) });
		await expect(dialog.getByRole("textbox", { name: "Title" })).toHaveValue("Synthetic report");
		await dialog.getByRole("button", { name: "Close" }).click();
		await expect(rows(page)).toHaveCount(1);
		await expect(page.locator(".signed-out-row")).toHaveCount(0);
		expect(sink.lists).toBeGreaterThan(1);
	});
});

test.describe("Add availability", () => {
	test("a Curator is told up front that a supervised curator's item cannot be added", async ({ page }) => {
		await signIn(page, ["Curator"]);
		const submittedBy = { subject: "auth0|synthetic-subject", permission: "curate:supervised" };
		await fakeApi(page, { lists: [[stagedItem({ submittedBy })]] });
		await openPending(page);
		const row = rowFor(page, firstId);
		await expect(row.locator(".pending-row__blocked")).toContainText("a supervisor adds it");
		await expect(row.getByRole("button", { name: "Resume" })).toHaveAccessibleDescription(/You cannot add this/);
	});
});

test.describe("signed-out queue dismiss", () => {
	test("a Curator dismisses a link after confirming, and the queue is fetched again", async ({ page }) => {
		await signIn(page, ["Curator"]);
		await fakeApi(page, { lists: [[]], items: {} });
		let queue = [{ id: 7, url: youTubeUrl, createdAt: "2026-12-20T10:11:12.000Z" }];
		const dismissed: string[] = [];
		await page.route("**/signed-out-submissions**", async (route) => {
			const method = route.request().method();
			if (method === "OPTIONS") {
				await route.fulfill({ status: 204 });
				return;
			}
			if (route.request().url().endsWith("/promote/preview")) {
				await json(route, previewAnswer);
				return;
			}
			if (method === "POST") {
				dismissed.push(new URL(route.request().url()).pathname);
				queue = [];
				await route.fulfill({ status: 202, body: "" });
				return;
			}
			await json(route, { submissions: queue, hasMore: false });
		});
		await openPending(page);
		await page.getByRole("button", { name: `Dismiss: ${youTubeUrl}` }).click();
		await expect(page.locator("mat-dialog-container")).toContainText(youTubeUrl);
		await page.getByRole("button", { name: "Yes" }).click();
		await expect(page.locator(".signed-out-row")).toHaveCount(0);
		expect(dismissed).toEqual(["/signed-out-submissions/7/dismiss"]);
	});
});
