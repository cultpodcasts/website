import { expect, Locator, Page, Route, test } from "@playwright/test";
import { catalogueE2eOrigin as appOrigin } from "./catalogue-origin";
import {
	azureSubmitCreated,
	azureSubmitStaged,
	lookupUnknownSpotifyOwner,
	lookupUnknownYouTubeOwner,
	stagedIds,
	submitUrlIds,
	submitUrlUrls,
	SUBMIT_STAGING_HEADER
} from "../src/app/submit-url-contract";

/**
 * Staged Add dialog (website #756, RPP #1211 S13): a Curator drops a link, the server stages it (`{ staged }`), and the
 * dialog confirms the kind and the parent. Real routes, faked API, synthetic data only. Everything sits behind the
 * server flag: the last test is the flag-off path, where `POST /submit` answers the pre-staging body and nothing new shows.
 */
const stagedId = stagedIds.stagedId;
const youTubeUrl = submitUrlUrls.youTubeUnknownOwner;
const spotifyUrl = submitUrlUrls.general;

type Staged = Record<string, unknown>;

function stagedItem(over: Staged = {}): Staged {
	return {
		id: stagedId,
		state: "Staged",
		source: "Website",
		submittedUrl: youTubeUrl,
		normalisedUrls: [youTubeUrl],
		etag: "\"etag-1\"",
		service: "youtube",
		createdAt: "2026-12-16T10:00:00Z",
		updatedAt: "2026-12-16T10:00:00Z",
		expiresAt: "2026-12-30T10:00:00Z",
		guess: { kind: "NewsReport", confidence: "High", reasons: ["The channel publishes news"] },
		scraped: { title: "Synthetic report", description: "A synthetic description.", showName: "Stage Channel", services: {} },
		owner: { title: "Stage Channel", youTubeChannelId: "UCstagechannel0001" },
		returns: [],
		...over
	};
}

const json = (route: Route, body: unknown, status = 200, headers: Record<string, string> = {}) =>
	route.fulfill({ status, contentType: "application/json", headers, body: JSON.stringify(body) });

type Sink = {
	submitHeaders?: Record<string, string>;
	commits: { body: Record<string, unknown>; ifMatch?: string }[];
	discards: Record<string, unknown>[];
	staticGets: number;
	writes: string[];
};

type Fake = {
	item: Staged;
	/** What POST /submit answers. Default: the staged acknowledgement. */
	submitBody?: unknown;
	commitStatus?: number;
	commitBody?: unknown;
	lookup?: unknown;
	parents?: Record<string, { id: string; name: string }>;
};

test.beforeEach(async ({ page }) => {
	await page.route("**/*", async (route) => {
		const url = route.request().url();
		if (url.startsWith(appOrigin)) {
			await route.continue();
			return;
		}
		await json(route, {});
	});
	await page.addInitScript(() => {
		(globalThis as { __E2E_CURATOR__?: boolean }).__E2E_CURATOR__ = true;
		(globalThis as { __E2E_ROLES__?: string[] }).__E2E_ROLES__ = ["Curator"];
	});
});

async function fakeStaging(page: Page, fake: Fake): Promise<Sink> {
	const sink: Sink = { commits: [], discards: [], staticGets: 0, writes: [] };
	await page.route("**/*", async (route) => {
		const request = route.request();
		const url = new URL(request.url());
		if (request.url().startsWith(appOrigin)) {
			await route.continue();
			return;
		}
		const method = request.method();
		const path = url.pathname;
		if (method !== "GET" && method !== "OPTIONS") {
			sink.writes.push(`${method} ${path}`);
		}
		if (method === "GET" && path === "/submit/lookup") {
			await json(route, fake.lookup ?? { known: false, kind: "podcast-service" });
			return;
		}
		if (method === "POST" && path === "/submit") {
			sink.submitHeaders = request.headers();
			await json(route, fake.submitBody ?? azureSubmitStaged(stagedId, "Episode", "High"), 200, fake.submitBody ? { "X-Origin": "true" } : {});
			return;
		}
		if (method === "GET" && path === `/staged-submissions/${stagedId}`) {
			sink.staticGets++;
			await json(route, fake.item);
			return;
		}
		if (method === "POST" && path === `/staged-submissions/${stagedId}/commit`) {
			sink.commits.push({ body: request.postDataJSON(), ifMatch: request.headers()["if-match"] });
			await json(route, fake.commitBody ?? { outcome: "Committed", kind: (request.postDataJSON() as { kind: string }).kind, parentCreated: true }, fake.commitStatus ?? 202);
			return;
		}
		if (method === "POST" && path === `/staged-submissions/${stagedId}/discard`) {
			sink.discards.push(request.postDataJSON());
			await route.fulfill({ status: 202, body: "" });
			return;
		}
		const parent = /^\/(tvshow|newsorganisation|podcast)\/(.+)$/.exec(path);
		if (method === "GET" && parent) {
			const found = fake.parents?.[`${parent[1]}:${decodeURIComponent(parent[2])}`];
			if (found) {
				await json(route, found);
				return;
			}
			await json(route, {}, 404);
			return;
		}
		await json(route, {});
	});
	return sink;
}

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

function addDialog(page: Page): Locator {
	return page.locator("mat-dialog-container").filter({ has: page.getByRole("heading", { name: "Add submission" }) });
}

async function openDialog(page: Page, fake: Fake, url = youTubeUrl) {
	const sink = await fakeStaging(page, fake);
	await drop(page, url);
	const dialog = addDialog(page);
	await expect(dialog.getByRole("heading", { name: "Add submission" })).toBeVisible();
	await expect(dialog.getByRole("textbox", { name: "Title" })).toHaveValue("Synthetic report");
	return { dialog, sink };
}

test.describe("stage then commit, per kind", () => {
	test("a news report under a new news organisation (steered), with the owner, claim and auto-indexing notes and no index-all control", async ({ page }) => {
		const { dialog, sink } = await openDialog(page, { item: stagedItem() });
		// A full curator sends no header (#958). The real server would then add at once: the fake still answers { staged }
		// only to open the Add dialog, which these tests are about.
		expect(sink.submitHeaders?.[SUBMIT_STAGING_HEADER.toLowerCase()]).toBeUndefined();
		await expect(dialog.locator("#guess-chip")).toContainText("High confidence");
		await expect(dialog.getByText("The channel publishes news")).toBeVisible();
		await expect(dialog.getByRole("radio", { name: "News report" })).toBeChecked();
		await expect(dialog.getByRole("textbox", { name: "New parent name" })).toHaveValue("Stage Channel");
		await expect(dialog.locator("#owner-id-line")).toContainText("YouTube channel UCstagechannel0001");
		await expect(dialog.locator("#claim-note")).toContainText("channel only");
		await expect(dialog.locator("#auto-indexing-note")).toContainText("Auto-indexing stays off");
		await expect(dialog.getByRole("checkbox")).toHaveCount(0);
		await expect(dialog.getByText(/index all|all episodes/i)).toHaveCount(0);
		await dialog.getByRole("button", { name: "Add" }).click();
		await expect.poll(() => sink.commits.length).toBe(1);
		expect(sink.commits[0].ifMatch).toBe("\"etag-1\"");
		expect(sink.commits[0].body).toEqual({ kind: "NewsReport", parent: { mode: "new", draft: { name: "Stage Channel" } } });
		await expect(page.getByText("News report added.")).toBeVisible();
		await expect(addDialog(page)).toHaveCount(0);
	});

	test("a TV episode under an existing TV show found by name", async ({ page }) => {
		const { dialog, sink } = await openDialog(page, {
			item: stagedItem({ guess: { kind: "TvShowEpisode", confidence: "Medium" } }),
			parents: { "tvshow:Known Show": { id: submitUrlIds.pageId, name: "Known Show" } }
		});
		await expect(dialog.getByRole("radio", { name: "TV episode" })).toBeChecked();
		await dialog.getByRole("radio", { name: "Find existing" }).check();
		await expect(dialog.getByRole("button", { name: "Add" })).toBeDisabled();
		await dialog.getByRole("textbox", { name: "Parent name" }).fill("Known Show");
		await dialog.getByRole("button", { name: "Find", exact: true }).click();
		await expect(dialog.locator("#parent-selected")).toContainText("Known Show");
		await dialog.getByRole("textbox", { name: "Description" }).fill("An edited description.");
		await dialog.getByRole("button", { name: "Add" }).click();
		await expect.poll(() => sink.commits.length).toBe(1);
		expect(sink.commits[0].body).toEqual({
			kind: "TvShowEpisode",
			parent: { mode: "existing", id: submitUrlIds.pageId },
			edits: { description: "An edited description." }
		});
		await expect(page.getByText("TV episode added.")).toBeVisible();
	});

	test("a film has no parent", async ({ page }) => {
		const { dialog, sink } = await openDialog(page, { item: stagedItem({ guess: { kind: "Film", confidence: "High" }, owner: null }) });
		await expect(dialog.getByRole("radio", { name: "Film" })).toBeChecked();
		await expect(dialog.getByText("A film has no parent.")).toBeVisible();
		await dialog.getByRole("button", { name: "Add" }).click();
		await expect.poll(() => sink.commits.length).toBe(1);
		expect(sink.commits[0].body).toEqual({ kind: "Film" });
		await expect(page.getByText("Film added.")).toBeVisible();
	});

	test("the Added snackbar offers Review and Edit when the outcome names the new item (#965)", async ({ page }) => {
		const { dialog } = await openDialog(page, {
			item: stagedItem({ guess: { kind: "Film", confidence: "High" }, owner: null }),
			commitBody: { outcome: "Committed", kind: "Film", childId: submitUrlIds.pageId, parentCreated: false }
		});
		await dialog.getByRole("button", { name: "Add" }).click();
		const snackbar = page.locator("mat-snack-bar-container");
		await expect(snackbar).toContainText("Film added.");
		await expect(snackbar.getByRole("button", { name: "Review" })).toBeVisible();
		await expect(snackbar.getByRole("button", { name: "Edit" })).toBeVisible();
	});

	test("a podcast episode: a Spotify link with an unknown owner preselects Podcast episode with a new podcast", async ({ page }) => {
		const spotifyItem = stagedItem({
			submittedUrl: spotifyUrl,
			normalisedUrls: [spotifyUrl],
			service: "spotify",
			guess: { kind: "NewsReport", confidence: "High" },
			owner: { title: null, spotifyShowId: lookupUnknownSpotifyOwner.owner.ids.spotifyShowId },
			scraped: { title: "Synthetic report", description: "A synthetic description.", showName: "Spotify Show", services: {} }
		});
		const { dialog, sink } = await openDialog(page, { item: spotifyItem, lookup: lookupUnknownSpotifyOwner }, spotifyUrl);
		await expect(dialog.getByRole("radio", { name: "Podcast episode" })).toBeChecked();
		await expect(dialog.getByRole("textbox", { name: "New parent name" })).toHaveValue("Spotify Show");
		await dialog.getByRole("button", { name: "Add" }).click();
		await expect.poll(() => sink.commits.length).toBe(1);
		expect(sink.commits[0].body).toEqual({ kind: "Episode", parent: { mode: "new", draft: { name: "Spotify Show" } } });
	});
});

test.describe("steer to a new parent", () => {
	test("Low confidence preselects Podcast episode with a visible Low chip, and the curator steers to a new news organisation in the same dialog", async ({ page }) => {
		const { dialog, sink } = await openDialog(page, {
			item: stagedItem({ guess: { kind: "Film", confidence: "Low" } }),
			lookup: lookupUnknownYouTubeOwner
		});
		await expect(dialog.getByRole("radio", { name: "Podcast episode" })).toBeChecked();
		await expect(dialog.locator("#low-chip")).toBeVisible();
		await dialog.getByRole("radio", { name: "News report" }).check();
		await expect(dialog.getByRole("textbox", { name: "New parent name" })).toHaveValue("Stage Channel");
		await dialog.getByRole("textbox", { name: "New parent name" }).fill("Stage Desk");
		await expect(dialog.locator("#owner-id-line")).toContainText("UCstagechannel0001");
		await expect(dialog.locator("#auto-indexing-note")).toBeVisible();
		await dialog.getByRole("button", { name: "Add" }).click();
		await expect.poll(() => sink.commits.length).toBe(1);
		expect(sink.commits[0].body).toEqual({ kind: "NewsReport", parent: { mode: "new", draft: { name: "Stage Desk" } } });
	});

	test("an owner a podcast already claims shows the owner and a Move to TV show link, and keeps the item pending", async ({ page }) => {
		const { dialog, sink } = await openDialog(page, {
			item: stagedItem({ guess: { kind: "TvShowEpisode", confidence: "High" } }),
			commitStatus: 422,
			commitBody: { outcome: "Rejected", message: "The new TvShow could not be created: PodcastOwnsOwner.", parentCreated: false }
		});
		await dialog.getByRole("button", { name: "Add" }).click();
		const claimed = dialog.locator("#claimed-owner");
		await expect(claimed).toContainText("Stage Channel");
		await expect(claimed.getByRole("button", { name: "Move to TV show" })).toBeVisible();
		expect(sink.commits).toHaveLength(1);
		await claimed.getByRole("button", { name: "Move to TV show" }).click();
		await expect(page).toHaveURL(/\/search\/Stage%20Channel$/);
		await expect(page.getByText("Saved as pending")).toBeVisible();
		expect(sink.discards).toEqual([]);
	});
});

test.describe("close, resume and discard", () => {
	test("Close keeps it pending with Saved as pending: Resume, and Resume reopens the same item", async ({ page }) => {
		const { dialog, sink } = await openDialog(page, { item: stagedItem() });
		await dialog.getByRole("button", { name: "Close" }).click();
		await expect(addDialog(page)).toHaveCount(0);
		await expect(page.getByText("Saved as pending")).toBeVisible();
		expect(sink.commits).toEqual([]);
		expect(sink.discards).toEqual([]);
		expect(sink.writes).toEqual(["POST /submit"]);
		await page.getByRole("button", { name: "Resume" }).click();
		const resumed = addDialog(page);
		await expect(resumed.getByRole("heading", { name: "Add submission" })).toBeVisible();
		await expect(resumed.getByRole("textbox", { name: "Title" })).toHaveValue("Synthetic report");
		expect(sink.staticGets).toBe(2);
		await resumed.getByRole("button", { name: "Add" }).click();
		await expect.poll(() => sink.commits.length).toBe(1);
	});

	test("Discard takes an optional reason, then discards and says so", async ({ page }) => {
		const { dialog, sink } = await openDialog(page, { item: stagedItem() });
		await dialog.getByRole("button", { name: "Discard" }).click();
		await expect(dialog.getByRole("button", { name: "Confirm discard" })).toBeEnabled();
		await dialog.getByRole("textbox", { name: "Discard reason" }).fill("Not a cult");
		await dialog.getByRole("button", { name: "Confirm discard" }).click();
		await expect.poll(() => sink.discards.length).toBe(1);
		expect(sink.discards[0]).toEqual({ reason: "Not a cult" });
		await expect(page.getByText("Discarded.")).toBeVisible();
		expect(sink.commits).toEqual([]);
	});
});

test.describe("server flag off", () => {
	test("the pre-staging success body leaves the submit flow unchanged: no Add dialog and no staged call", async ({ page }) => {
		const sink = await fakeStaging(page, { item: stagedItem(), submitBody: azureSubmitCreated(submitUrlIds.pageId) });
		await drop(page, youTubeUrl);
		await expect.poll(() => sink.writes.length).toBe(1);
		await expect(page.getByText(/episode created|Podcast Created|Podcast Sent/i).first()).toBeVisible();
		await expect(addDialog(page)).toHaveCount(0);
		expect(sink.staticGets).toBe(0);
		expect(sink.commits).toEqual([]);
	});
});
