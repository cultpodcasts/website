import { expect, Page, Route, test } from "@playwright/test";
import { GuidService } from "../src/app/guid.service";
import { catalogueE2eOrigin as appOrigin } from "./catalogue-origin";

/**
 * News report / TV episode / film curator edit against real routes with a faked API (synthetic data only):
 * hub submit → snackbar Review + Edit (Review → `/episodes`), the news report page Edit, the TV episode page Edit,
 * and for films the film page Edit, the toolbar submit snackbar and the review page row. Also the podcast Edit
 * Episode dialog's Catalogue tab (Move to film / Attach as trailer / Attach as TV trailer/clip / Move to TV show / Merge duplicates).
 * Set CATALOGUE_EDIT_SCREENSHOTS=dir to save PR screenshots.
 */
const guids = new GuidService();
const reportId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const episodeId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const outletId = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const showId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const filmId = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const podcastId = "abababab-abab-4bab-8bab-abababababab";
const podcastEpisodeId = "cdcdcdcd-cdcd-4dcd-8dcd-cdcdcdcdcdcd";
const screenshotDir = process.env["CATALOGUE_EDIT_SCREENSHOTS"];

function searchDoc(id: string, kind: string, title: string, parent: string) {
	return { id, title, seriesName: parent, description: "Synthetic description", contentKind: kind, release: "2026-01-02T00:00:00.000Z", duration: "00:06:30" };
}

const playable = {
	description: "A synthetic report about nothing in particular.",
	release: "2026-01-02",
	duration: "0:06:30",
	explicit: false,
	ignored: false,
	removed: false,
	posted: false,
	tweeted: true,
	blueskyPosted: true,
	subjects: ["Politics"],
	searchTerms: null,
	hashTag: "#desk",
	language: null,
	guests: ["Ann Example"],
	guestPeople: [{ id: "p1", name: "Ann Example" }],
	guestSuggestions: [
		{
			person: { id: "p3", name: "Chris Suggested" },
			matchResults: [{ term: "Chris", matches: 1 }]
		}
	]
};
const report = { ...playable, id: reportId, title: "Bulletin", newsOrganisationId: outletId, newsOrganisationName: "Desk" };
const tvEpisode = {
	...playable,
	id: episodeId,
	title: "Part",
	tvShowId: showId,
	tvShowName: "Nightly",
	imdbId: "tt0000001",
	tvdbId: null,
	tmdbId: null
};

/** Synthetic `film/{id}` GET: publisher fields + playable fields, `name` not `title`, year-only release. */
const film = {
	...playable,
	id: filmId,
	name: "One Off",
	publisher: "Example Pictures",
	description: "A synthetic film about nothing in particular.",
	release: "1999",
	duration: "1:42:00",
	subjects: ["Arts"],
	defaultSubject: "Arts",
	twitterHandle: "",
	imdbId: "tt0000002",
	tmdbId: null,
	services: null
};

const json = (route: Route, body: unknown, status = 200, headers: Record<string, string> = {}) =>
	route.fulfill({ status, contentType: "application/json", headers, body: JSON.stringify(body) });

test.beforeEach(async ({ page }) => {
	await page.route("**/*", async (route) => {
		const url = route.request().url();
		if (url.startsWith(appOrigin) || (screenshotDir && /fonts\.(googleapis|gstatic)\.com/.test(url))) {
			await route.continue();
			return;
		}
		if (route.request().method() === "POST" && url.includes("/search")) {
			const filter = String(route.request().postDataJSON()?.filter ?? "");
			const value = filter.includes("'Desk'") || filter.includes(reportId)
				? [searchDoc(reportId, "NewsReport", "Bulletin", "Desk")]
				: filter.includes("'Nightly'") || filter.includes(episodeId)
					? [searchDoc(episodeId, "TvShowEpisode", "Part", "Nightly")]
					: filter.includes(filmId) || filter.includes("title eq 'One Off'")
						? [searchDoc(filmId, "Film", "One Off", "One Off")]
						: filter.includes(podcastEpisodeId)
							? [searchDoc(podcastEpisodeId, "Episode", "Pilot", "Show")]
							: [];
			await json(route, { value });
			return;
		}
		await json(route, {});
	});
	await page.addInitScript(() => {
		(globalThis as { __E2E_CURATOR__?: boolean }).__E2E_CURATOR__ = true;
		(globalThis as { __E2E_ROLES__?: string[] }).__E2E_ROLES__ = ["Curator"];
	});
});

/** The `/subjects`, `/people`, `/languages` lookups shared with the podcast Edit Episode dialog. */
async function fakeLookups(page: Page) {
	await page.route("**/subjects", (route) => json(route, [{ name: "Politics" }, { name: "Sport" }, { name: "Arts" }, { name: "Film" }]));
	await page.route("**/people", (route) => json(route, [{ id: "p1", name: "Ann Example" }, { id: "p2", name: "Bob Sample" }]));
	await page.route("**/languages", (route) => json(route, { en: "English", fr: "French", de: "German" }));
	await page.route(`**/newsorganisation/${outletId}/shows`, (route) => json(route, []));

	await page.route(`**/newsorganisation/${outletId}`, (route) => json(route, { id: outletId, name: "Desk", defaultSubject: "Politics" }));
	await page.route(`**/tvshow/${showId}`, (route) => json(route, { id: showId, name: "Nightly" }));
}

/** GET returns the synthetic playable; PATCH records the body and answers 202. */
async function fakePlayable(page: Page, path: string, dto: unknown, sink: { body?: unknown }) {
	await page.route(`**/${path}`, async (route) => {
		if (route.request().method() === "PATCH") {
			sink.body = route.request().postDataJSON();
			await json(route, { searchIndexerState: "Executed" }, 202);
			return;
		}
		await json(route, dto);
	});
}

async function shot(page: Page, name: string) {
	if (screenshotDir) {
		await page.waitForTimeout(600); // let the tab slide finish
		await page.screenshot({ path: `${screenshotDir}/${name}.png` });
	}
}

async function submitToDeskHub(page: Page) {
	await page.route("**/newsorganisation/Desk", (route) => json(route, { id: outletId, name: "Desk" }));
	await page.route("**/submit", (route) =>
		json(
			route,
			{ success: { episode: "Created", podcast: "NotCreated", contentKind: "NewsReport", playableId: reportId } },
			200,
			{ "X-Origin": "true", "Access-Control-Expose-Headers": "X-Origin" }
		));
	await page.goto(`/news/${encodeURIComponent("Desk")}`);
	await expect(page.getByText("Bulletin").first()).toBeVisible();
	await page.locator("app-series-hub-menu #sort").click();
	await page.getByRole("menuitem", { name: /Submit Url for News Outlet/ }).click();
	const dialog = page.locator("mat-dialog-container");
	await dialog.getByPlaceholder("Podcast Url").fill("https://www.youtube.com/watch?v=abc123def45");
	await dialog.getByRole("button", { name: "Save" }).click();
	const snack = page.locator("app-submit-url-origin-response-snackbar");
	await expect(snack).toContainText("News created.");
	await expect(snack.getByRole("button")).toHaveText(["Review", "Edit"]);
	return snack;
}

test.describe("news report / TV episode curator edit", () => {
	test("hub submit shows Review + Edit; Review opens the review list for the report id", async ({ page }) => {
		const row = {
			id: reportId, title: "Bulletin", displayTitle: "Bulletin", description: "Synthetic", posted: false, tweeted: false, ignored: false, removed: false,
			explicit: false, release: "2026-01-02T00:00:00Z", duration: "00:06:30", subjects: ["Politics"],
			contentKind: "NewsReport", podcastName: "Desk", parentId: outletId, parentName: "Desk"
		};
		await page.route(`**/episode/${reportId}`, (route) => json(route, row));
		const snack = await submitToDeskHub(page);
		await shot(page, "snackbar-review-edit");
		await snack.getByRole("button", { name: "Review" }).click();
		await expect(page).toHaveURL(new RegExp(`/episodes/${encodeURIComponent(JSON.stringify([reportId]))}$`));
		// Curator news card (displayTitle from GET /episode/{id}); actions prove the review row rendered.
		await expect(page.getByRole("button", { name: "News report actions" })).toBeVisible();
	});

	test("hub submit Edit opens the news report dialog and PATCHes only the changed fields", async ({ page }) => {
		const sink: { body?: unknown } = {};
		await fakeLookups(page);
		await fakePlayable(page, `newsreport/${reportId}`, report, sink);
		const snack = await submitToDeskHub(page);
		await snack.getByRole("button", { name: "Edit" }).click();
		const dialog = page.locator("mat-dialog-container");
		await expect(dialog.getByRole("heading", { name: "Edit News Report" })).toBeVisible();
		await expect(dialog.getByRole("tab")).toHaveText(["Details", "Flags", "Urls", "Meta", "Images", "Also on YouTube", "Guests", "Catalogue"]);
		await expect(dialog.locator("#parent-name")).toHaveText("Desk");
		await dialog.getByLabel("Title").fill("Bulletin (edited)");
		await shot(page, "news-edit-details");
		await dialog.getByRole("tab", { name: "Flags" }).click();
		await dialog.getByRole("checkbox", { name: "Bluesky posted" }).uncheck();
		await shot(page, "news-edit-flags");
		await dialog.getByRole("tab", { name: "Meta" }).click();
		await dialog.getByRole("combobox", { name: "Subjects" }).click();
		await page.getByRole("option", { name: "Sport" }).click();
		await page.keyboard.press("Escape");
		await expect(page.getByRole("listbox")).toHaveCount(0);
		await dialog.getByRole("combobox", { name: "Language" }).click();
		await page.getByRole("option", { name: "French" }).click();
		await shot(page, "news-edit-meta");
		await dialog.getByRole("tab", { name: "Guests" }).click();
		await dialog.getByRole("combobox", { name: "Guests" }).click();
		await page.getByRole("option", { name: "Bob Sample" }).click();
		await page.keyboard.press("Escape");
		await expect(page.getByRole("listbox")).toHaveCount(0);
		await shot(page, "news-edit-guests");
		// Website #658: the moves live on the last Catalogue tab, like the podcast Edit Episode dialog.
		await dialog.getByRole("tab", { name: "Catalogue" }).click();
		await expect(dialog.getByRole("tabpanel").getByRole("button")).toHaveText(["Move to show", "Return to desk", "Move to TV show", "Move to film"]);
		await shot(page, "news-edit-catalogue");
		await dialog.getByRole("button", { name: "Submit" }).click();
		await expect.poll(() => sink.body).toEqual({
			title: "Bulletin (edited)",
			blueskyPosted: false,
			subjects: ["Politics", "Sport"],
			guests: ["Ann Example", "Bob Sample"],
			language: "fr"
		});
		await expect(page.getByText("News report updated")).toBeVisible();
	});

	test("the review list Index News Org posts the outlet index route and Review opens the hub", async ({ page }) => {
		const row = {
			id: reportId, title: "Bulletin", displayTitle: "Bulletin", description: "Synthetic", posted: false, tweeted: false, ignored: false, removed: false,
			explicit: false, release: "2026-01-02T00:00:00Z", duration: "00:06:30", subjects: ["Politics"],
			contentKind: "NewsReport", podcastName: "Desk", parentId: outletId, parentName: "Desk"
		};
		await page.route(`**/episode/${reportId}`, (route) => json(route, row));
		let indexPosts = 0;
		await page.route("**/newsorganisation/index/Desk", async (route) => {
			expect(route.request().method()).toBe("POST");
			indexPosts++;
			await json(route, { indexedItemIds: ["a", "b"], searchIndexerState: "Executed" });
		});
		await page.goto(`/episodes/${encodeURIComponent(JSON.stringify([reportId]))}`);
		await page.getByRole("button", { name: "News report actions" }).click();
		await page.getByRole("menuitem", { name: "Index News Org" }).click();
		const snack = page.locator("mat-snack-bar-container");
		await expect(snack).toContainText("News Outlet indexed. 2 items updated.");
		expect(indexPosts).toBe(1);
		await snack.getByRole("button", { name: "Review" }).click();
		await expect(page).toHaveURL(/\/news\/Desk$/);
	});

	test("the review list multi-selects news reports and moves them to one news show, then re-reads them (RPP #1945)", async ({ page }) => {
		const secondId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2";
		const morning = "11111111-1111-4111-8111-111111111111";
		const row = (id: string, title: string) => ({
			id, title, displayTitle: title, description: "Synthetic", posted: false, tweeted: false, ignored: false, removed: false,
			explicit: false, release: "2026-01-02T00:00:00Z", duration: "00:06:30", subjects: ["Politics"],
			contentKind: "NewsReport", podcastName: "Desk", parentId: outletId, parentName: "Desk"
		});
		let rereads = 0;
		await page.route(`**/episode/${reportId}`, (route) => json(route, row(reportId, "Bulletin")));
		await page.route(`**/episode/${secondId}`, (route) => {
			rereads++;
			return json(route, row(secondId, "Late edition"));
		});
		await page.route(`**/newsreport/${reportId}`, (route) => json(route, report));
		await page.route(`**/newsreport/${secondId}`, (route) => json(route, { ...report, id: secondId, title: "Late edition" }));
		await page.route(`**/newsorganisation/${outletId}/shows`, (route) => json(route, [{ id: morning, name: "Morning Show" }]));
		const sink: { body?: unknown } = {};
		await page.route(`**/newsshow/${morning}/reports/move`, async (route) => {
			sink.body = route.request().postDataJSON();
			await json(route, {
				targetNewsShowId: morning, targetNewsShowName: "Morning Show", movedReportIds: [reportId, secondId],
				alreadyMovedReportIds: [], notFoundReportIds: [], conflictReportIds: []
			}, 202);
		});
		await page.goto(`/episodes/${encodeURIComponent(JSON.stringify([reportId, secondId]))}`);
		await page.getByRole("checkbox", { name: "Select news report Bulletin" }).check();
		await page.getByRole("checkbox", { name: "Select news report Late edition" }).check();
		await expect(page.getByRole("status").filter({ hasText: "2 news reports selected" })).toBeVisible();
		await page.getByRole("button", { name: "Move to show..." }).click();
		await page.getByLabel("Move to show").selectOption({ label: "Morning Show" });
		const before = rereads;
		await page.getByRole("button", { name: "Move to show", exact: true }).click();
		await expect(page.getByText("2 of 2 reports moved to Morning Show.")).toBeVisible();
		expect(sink.body).toEqual({ reportIds: [reportId, secondId] });
		await expect.poll(() => rereads).toBeGreaterThan(before);
		await expect(page.getByText("2 news reports selected")).toHaveCount(0);
	});

	test("the news report page Edit opens the news report dialog, not the podcast editor", async ({ page }) => {
		const sink: { body?: unknown } = {};
		await fakeLookups(page);
		await fakePlayable(page, `newsreport/${reportId}`, report, sink);
		let podcastEpisodeGet = false;
		await page.route("**/episode/**", (route) => {
			podcastEpisodeGet = true;
			return json(route, {}, 404);
		});
		await page.goto(`/news/${encodeURIComponent("Desk")}/${guids.toCatalogueShortId(reportId, "NewsReport")}`);
		await expect(page.getByRole("heading", { name: "Bulletin" })).toBeVisible();
		await page.getByRole("button", { name: "News report actions" }).click();
		await expect(page.getByRole("menuitem")).toHaveText([/Edit News Report/, /Post News Report/]);
		await page.getByRole("menuitem", { name: "Edit News Report" }).click();
		const dialog = page.locator("mat-dialog-container");
		await expect(dialog.getByRole("heading", { name: "Edit News Report" })).toBeVisible();
		await dialog.getByRole("tab", { name: "Flags" }).click();
		await dialog.getByRole("checkbox", { name: "Removed" }).check();
		await dialog.getByRole("button", { name: "Submit" }).click();
		await expect.poll(() => sink.body).toEqual({ removed: true });
		await expect(page.getByText("News report updated")).toBeVisible();
		expect(podcastEpisodeGet).toBe(false);
	});

	test("the news report dialog shows the current news show and disables Return to desk once the report is back on the desk (#808)", async ({ page }) => {
		const morning = "11111111-1111-4111-8111-111111111111";
		await fakeLookups(page);
		await page.route(`**/newsorganisation/${outletId}/shows`, (route) => json(route, [{ id: morning, name: "Morning Show" }]));
		let onShow = true;
		await page.route(`**/newsreport/${reportId}`, (route) =>
			json(route, onShow ? { ...report, newsShowId: morning, newsShowName: "Morning Show" } : report));
		let clears = 0;
		await page.route("**/newsshow/reports/clear", async (route) => {
			clears++;
			onShow = false;
			// CQRS: an empty 202; the dialog re-GETs the report to learn the show.
			await route.fulfill({ status: 202, body: "" });
		});
		await page.goto(`/news/${encodeURIComponent("Desk")}/${guids.toCatalogueShortId(reportId, "NewsReport")}`);
		await page.getByRole("button", { name: "News report actions" }).click();
		await page.getByRole("menuitem", { name: "Edit News Report" }).click();
		const dialog = page.locator("mat-dialog-container");
		await dialog.getByRole("tab", { name: "Catalogue" }).click();
		await expect(dialog.locator(".news-show-current")).toHaveText("Current show: Morning Show");
		await expect(dialog.getByRole("button", { name: "Return to desk" })).toBeEnabled();
		await dialog.getByRole("button", { name: "Return to desk" }).click();
		await expect.poll(() => clears).toBe(1);
		await expect(dialog.locator(".news-show-current")).toHaveText("Current show: None (on the desk)");
		await expect(dialog.getByRole("button", { name: "Return to desk" })).toBeDisabled();
	});

	test("saving a news report shows Saving, disables Submit and Close, and the dialog closes when the PATCH returns (#802)", async ({ page }) => {
		const sink: { body?: unknown } = {};
		await fakeLookups(page);
		let releasePatch!: () => void;
		const held = new Promise<void>((resolve) => (releasePatch = resolve));
		let patches = 0;
		await page.route(`**/newsreport/${reportId}`, async (route) => {
			if (route.request().method() === "PATCH") {
				patches++;
				sink.body = route.request().postDataJSON();
				await held;
				await json(route, { searchIndexerState: "Executed" }, 202);
				return;
			}
			await json(route, report);
		});
		await page.goto(`/news/${encodeURIComponent("Desk")}/${guids.toCatalogueShortId(reportId, "NewsReport")}`);
		await page.getByRole("button", { name: "News report actions" }).click();
		await page.getByRole("menuitem", { name: "Edit News Report" }).click();
		const dialog = page.locator("mat-dialog-container");
		await dialog.getByRole("tab", { name: "Flags" }).click();
		await dialog.getByRole("checkbox", { name: "Removed" }).check();
		await dialog.getByRole("button", { name: "Submit" }).click();
		await expect(dialog.getByRole("status")).toContainText("Saving");
		await expect(dialog.locator("mat-dialog-content")).toHaveAttribute("aria-busy", "true");
		await expect(dialog.getByRole("button", { name: "Submit" })).toBeDisabled();
		await expect(dialog.getByRole("button", { name: "Close" })).toBeDisabled();
		releasePatch();
		await expect(page.getByText("News report updated")).toBeVisible();
		expect(patches).toBe(1);
	});

	test("the TV episode page Edit opens the full TV dialog with an Identity tab", async ({ page }) => {
		const sink: { body?: unknown } = {};
		await fakeLookups(page);
		await fakePlayable(page, `tvshowepisode/${episodeId}`, tvEpisode, sink);
		await page.goto(`/tv/${encodeURIComponent("Nightly")}/${guids.toCatalogueShortId(episodeId, "TvShowEpisode")}`);
		await expect(page.getByRole("heading", { name: "Part" })).toBeVisible();
		await page.getByRole("button", { name: "TV episode actions" }).click();
		await page.getByRole("menuitem", { name: "Edit TV Episode" }).click();
		const dialog = page.locator("mat-dialog-container");
		await expect(dialog.getByRole("heading", { name: "Edit TV Episode" })).toBeVisible();
		await expect(dialog.getByRole("tab")).toHaveText(["Details", "Flags", "Urls", "Meta", "Images", "Also on YouTube", "Guests", "Identity"]);
		await expect(dialog.locator("#parent-name")).toHaveText("Nightly");
		await dialog.getByLabel("Description").fill("Edited synthetic description");
		await shot(page, "tv-edit-details");
		await dialog.getByRole("tab", { name: "Identity" }).click();
		await expect(dialog.getByRole("textbox", { name: "IMDb id" })).toHaveValue("tt0000001");
		await dialog.getByRole("textbox", { name: "TheTVDB id" }).fill("4242");
		await shot(page, "tv-edit-identity");
		await dialog.getByRole("button", { name: "Submit" }).click();
		await expect.poll(() => sink.body).toEqual({
			description: "Edited synthetic description",
			tvdbId: 4242
		});
		await expect(page.getByText("TV episode updated")).toBeVisible();
	});

	test("searching from a news report page is a normal site search, not a podcast search on the outlet", async ({ page }) => {
		await page.goto(`/news/${encodeURIComponent("Desk")}/${guids.toCatalogueShortId(reportId, "NewsReport")}`);
		await expect(page.getByRole("heading", { name: "Bulletin" })).toBeVisible();
		const search = page.getByRole("combobox", { name: "Search" });
		await search.fill("election");
		await search.press("Enter");
		await expect(page).toHaveURL(/\/search\/election$/);
	});
});

test.describe("podcast Edit Episode Catalogue tab", () => {
	test("the podcast Edit Episode dialog keeps Close next to Submit and puts the moves on a Catalogue tab", async ({ page }) => {
		await fakeLookups(page);
		// Any non-GET request to any route counts (POST /search is a read): Cancel must send nothing at all.
		const writes: string[] = [];
		page.on("request", (request) => {
			const isSearchRead = request.method() === "POST" && new URL(request.url()).pathname.endsWith("/search");
			if (!["GET", "HEAD", "OPTIONS"].includes(request.method()) && !isSearchRead) {
				writes.push(`${request.method()} ${request.url()}`);
			}
		});
		await page.route(`**/episode/Show/${podcastEpisodeId}`, (route) =>
			json(route, {
				...playable,
				id: podcastEpisodeId,
				title: "Pilot",
				release: "2026-01-02T00:00:00Z",
				bluesky: false,
				urls: {},
				images: {}
			}));
		await page.route(`**/podcast/Show/${podcastEpisodeId}`, (route) => json(route, { id: podcastId, name: "Show", defaultSubject: "Politics" }));
		await page.goto(`/podcast/${encodeURIComponent("Show")}/${guids.toBase64(podcastEpisodeId)}`);
		await expect(page.getByRole("heading", { name: "Pilot" })).toBeVisible();
		await page.getByRole("button", { name: "Episode actions" }).click();
		await page.getByRole("menuitem", { name: "Edit Episode" }).click();
		const dialog = page.locator("mat-dialog-container").filter({ has: page.getByRole("heading", { name: "Edit Episode" }) });
		await expect(dialog.getByRole("heading", { name: "Edit Episode" })).toBeVisible();
		await expect(dialog.locator("mat-dialog-actions button")).toHaveText(["Close", "Submit"]);
		await expect(dialog.getByRole("tab")).toHaveText(["Details", "Flags", "Urls", "Meta", "Images", "Also on YouTube", "Guests", "Catalogue"]);
		await shot(page, "episode-edit-details");
		await dialog.getByRole("tab", { name: "Catalogue" }).click();
		await expect(dialog.getByRole("tabpanel").getByRole("button")).toHaveText([
			"Move to film",
			"Attach as trailer",
			"Attach as TV trailer/clip",
			"Move to TV show",
			"Merge duplicates"
		]);
		await shot(page, "episode-edit-catalogue");
		await dialog.getByRole("button", { name: "Move to film" }).click();
		const confirm = page.locator("mat-dialog-container").filter({ has: page.getByRole("heading", { name: "Move to film" }) });
		await expect(confirm).toBeVisible();
		await expect(confirm.getByRole("button", { name: "New film" })).toHaveCount(0);
		await expect(confirm.getByRole("button", { name: "Existing film" })).toHaveCount(0);
		await expect(confirm.getByRole("combobox", { name: "Film" })).toBeVisible();
		await confirm.getByRole("button", { name: "Cancel" }).click();
		await expect(confirm).toHaveCount(0);
		await expect(dialog.getByRole("heading", { name: "Edit Episode" })).toBeVisible();
		await dialog.getByRole("button", { name: "Merge duplicates" }).click();
		const merge = page.locator("mat-dialog-container").filter({ has: page.getByRole("heading", { name: "Merge duplicates" }) });
		await expect(merge).toBeVisible();
		await expect(merge.getByRole("textbox", { name: "Source episode ids" })).toBeVisible();
		// website#810: a pasted site episode URL or bare compact id enables Merge; junk says why it is blocked (never clicked).
		const sources = merge.getByRole("textbox", { name: "Source episode ids" });
		const mergeButton = merge.getByRole("button", { name: "Merge", exact: true });
		await sources.fill("https://cultpodcasts.com/podcast/Meghan%20Murphy/-YQ-qWxbz0_Dxg6QaYZA5A");
		await expect(mergeButton).toBeEnabled();
		await sources.fill("-YQ-qWxbz0_Dxg6QaYZA5A");
		await expect(mergeButton).toBeEnabled();
		await sources.fill("not-an-episode");
		await expect(mergeButton).toBeDisabled();
		await expect(merge.getByRole("alert")).toContainText("Not an episode id");
		await merge.getByRole("button", { name: "Cancel" }).click();
		await expect(merge).toHaveCount(0);
		await expect(dialog.getByRole("heading", { name: "Edit Episode" })).toBeVisible();
		expect(writes).toEqual([]);
	});

	test("a film with the episode's name is selected, and Move to film merges into it", async ({ page }) => {
		await fakeLookups(page);
		await page.route("**/search-suggestions", (route) => json(route, {
			generatedAtUtc: "2026-11-14T00:00:00Z",
			entries: [{
				type: "film",
				canonical: "Pilot",
				searchText: "pilot",
				id: filmId
			}]
		}));
		let moveBody: unknown;
		await page.route(`**/episode/${podcastId}/${podcastEpisodeId}/film`, async (route) => {
			moveBody = route.request().postDataJSON();
			await json(route, { filmId, name: "Pilot" }, 202);
		});
		await page.route(`**/episode/Show/${podcastEpisodeId}`, (route) =>
			json(route, {
				...playable,
				id: podcastEpisodeId,
				title: "Pilot",
				release: "2026-01-02T00:00:00Z",
				bluesky: false,
				urls: {},
				images: {}
			}));
		await page.route(`**/podcast/Show/${podcastEpisodeId}`, (route) => json(route, { id: podcastId, name: "Show", defaultSubject: "Politics" }));
		await page.goto(`/podcast/${encodeURIComponent("Show")}/${guids.toBase64(podcastEpisodeId)}`);
		await expect(page.getByRole("heading", { name: "Pilot" })).toBeVisible();
		await page.getByRole("button", { name: "Episode actions" }).click();
		await page.getByRole("menuitem", { name: "Edit Episode" }).click();
		const editor = page.locator("mat-dialog-container").filter({ has: page.getByRole("heading", { name: "Edit Episode" }) });
		await editor.getByRole("tab", { name: "Catalogue" }).click();
		await editor.getByRole("button", { name: "Move to film" }).click();
		const confirm = page.locator("mat-dialog-container").filter({ has: page.getByRole("heading", { name: "Move to film" }) });
		await expect(confirm.getByRole("status")).toContainText("Film: Pilot");
		await expect(confirm.getByText("makes it a film")).toHaveCount(0);
		await confirm.getByRole("button", { name: "Move to film" }).click();
		await expect.poll(() => moveBody).toEqual({ filmId });
		await expect(confirm).toHaveCount(0);
	});
});

test.describe("attach as trailer (#664)", () => {
	test("a typed film name nobody has offers Create film as a panel option (no separate button) even while suggestions hang; picking it attaches with createFilm", async ({ page }) => {
		await fakeLookups(page);
		// The suggestions corpus never answers: Create film must not depend on it.
		await page.route("**/search-suggestions", () => undefined);
		let attachBody: unknown;
		await page.route(`**/episode/${podcastId}/${podcastEpisodeId}/trailer`, async (route) => {
			attachBody = route.request().postDataJSON();
			await json(route, { filmId, name: "Faderhuset", filmCreated: true }, 202);
		});
		await page.route(`**/episode/Show/${podcastEpisodeId}`, (route) =>
			json(route, { ...playable, id: podcastEpisodeId, title: "Pilot", release: "2026-01-02T00:00:00Z", bluesky: false, urls: {}, images: {} }));
		await page.route(`**/podcast/Show/${podcastEpisodeId}`, (route) => json(route, { id: podcastId, name: "Show", defaultSubject: "Politics" }));
		await page.goto(`/podcast/${encodeURIComponent("Show")}/${guids.toBase64(podcastEpisodeId)}`);
		await expect(page.getByRole("heading", { name: "Pilot" })).toBeVisible();
		await page.getByRole("button", { name: "Episode actions" }).click();
		await page.getByRole("menuitem", { name: "Edit Episode" }).click();
		const editor = page.locator("mat-dialog-container").filter({ has: page.getByRole("heading", { name: "Edit Episode" }) });
		await editor.getByRole("tab", { name: "Catalogue" }).click();
		await expect(editor.getByText("creating the film if it doesn't exist yet")).toBeVisible();
		await editor.getByRole("button", { name: "Attach as trailer" }).click();
		const dialog = page.locator("mat-dialog-container").filter({ has: page.getByRole("heading", { name: "Attach as trailer" }) });
		await expect(dialog).toBeVisible();
		const attach = dialog.locator("mat-dialog-actions").getByRole("button", { name: "Attach as trailer" });
		await dialog.getByRole("combobox", { name: "Film" }).pressSequentially("Faderhuset", { delay: 20 });
		await expect(dialog.getByRole("button", { name: /Create film/ })).toHaveCount(0);
		const option = page.getByRole("option", { name: /Create film "Faderhuset"/ });
		await expect(option).toBeVisible();
		await shot(page, "attach-trailer-create-option");
		await expect(attach).toBeDisabled();
		await option.click();
		await expect(dialog.getByRole("status")).toContainText("New film: Faderhuset");
		await expect(dialog.getByRole("combobox", { name: "Film" })).toHaveValue("Faderhuset");
		await shot(page, "attach-trailer-create-picked");
		await attach.click();
		await expect.poll(() => attachBody).toEqual({ createFilm: true, filmName: "Faderhuset" });
		await expect(dialog).toHaveCount(0);
	});

	test("with a full page of near-match films, Create film is the first option and in view without scrolling; picking it is announced", async ({ page }) => {
		await fakeLookups(page);
		const nearMatches = Array.from({ length: 12 }, (_, i) => `Faderhuset Chronicle ${i + 1}`);
		await page.route("**/search-suggestions", (route) => json(route, {
			generatedAtUtc: "2026-11-14T00:00:00Z",
			entries: nearMatches.map((name, i) => ({
				type: "film",
				canonical: name,
				searchText: name.toLowerCase(),
				id: `00000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`
			}))
		}));
		await page.route(`**/episode/Show/${podcastEpisodeId}`, (route) =>
			json(route, { ...playable, id: podcastEpisodeId, title: "Pilot", release: "2026-01-02T00:00:00Z", bluesky: false, urls: {}, images: {} }));
		await page.route(`**/podcast/Show/${podcastEpisodeId}`, (route) => json(route, { id: podcastId, name: "Show", defaultSubject: "Politics" }));
		await page.goto(`/podcast/${encodeURIComponent("Show")}/${guids.toBase64(podcastEpisodeId)}`);
		await expect(page.getByRole("heading", { name: "Pilot" })).toBeVisible();
		await page.getByRole("button", { name: "Episode actions" }).click();
		await page.getByRole("menuitem", { name: "Edit Episode" }).click();
		const editor = page.locator("mat-dialog-container").filter({ has: page.getByRole("heading", { name: "Edit Episode" }) });
		await editor.getByRole("tab", { name: "Catalogue" }).click();
		await editor.getByRole("button", { name: "Attach as trailer" }).click();
		const dialog = page.locator("mat-dialog-container").filter({ has: page.getByRole("heading", { name: "Attach as trailer" }) });
		await dialog.getByRole("combobox", { name: "Film" }).pressSequentially("Faderhuset", { delay: 20 });
		const options = page.getByRole("listbox").getByRole("option");
		// The suggestions have arrived (10 shown), and Create film sits above them.
		await expect(options).toHaveCount(11);
		await expect(options.first()).toHaveText(/Create film "Faderhuset"/);
		await expect(options.nth(1)).toHaveText("Faderhuset Chronicle 1");
		await expect(options.first()).toBeInViewport();
		await shot(page, "attach-trailer-create-first");
		await options.first().click();
		await expect(dialog.getByRole("status")).toContainText("New film: Faderhuset");
		// The CDK live announcer's always-present region reads the pick out.
		await expect(page.locator(".cdk-live-announcer-element")).toHaveText("New film picked: Faderhuset. Attach as trailer creates it.");
	});
});
test.describe("reorder selected subjects and guests", () => {
	test("drag a selected subject by its right-hand handle and Alt+Arrow a guest; the PATCH sends only the new orders", async ({ page }) => {
		const sink: { body?: unknown } = {};
		await fakeLookups(page);
		await fakePlayable(page, `newsreport/${reportId}`, {
			...report,
			subjects: ["Politics", "Sport", "Arts"],
			guests: ["Ann Example", "Bob Sample"]
		}, sink);
		await page.goto(`/news/${encodeURIComponent("Desk")}/${guids.toCatalogueShortId(reportId, "NewsReport")}`);
		await expect(page.getByRole("heading", { name: "Bulletin" })).toBeVisible();
		await page.getByRole("button", { name: "News report actions" }).click();
		await page.getByRole("menuitem", { name: "Edit News Report" }).click();
		const dialog = page.locator("mat-dialog-container");
		await expect(dialog.getByRole("heading", { name: "Edit News Report" })).toBeVisible();

		await dialog.getByRole("tab", { name: "Meta" }).click();
		await dialog.getByRole("combobox", { name: "Subjects" }).click();
		const listbox = page.getByRole("listbox");
		const options = listbox.getByRole("option");
		await expect(options.nth(0)).toHaveText("Politics");
		await expect(options.nth(2)).toHaveText("Arts");
		// The outlet default, Politics, is selected, so it is listed once, in the selected group only (#584).
		await expect(listbox.getByRole("option", { name: "Politics", exact: true })).toHaveCount(1);

		// Only the three selected options get a handle, and it sits on the right of the row.
		const handles = listbox.locator("app-select-reorder-handle");
		await expect(handles).toHaveCount(3);
		const arts = listbox.getByRole("option", { name: "Arts" });
		const handle = arts.locator("app-select-reorder-handle");
		const optionBox = (await arts.boundingBox())!;
		const handleBox = (await handle.boundingBox())!;
		expect(handleBox.x).toBeGreaterThan(optionBox.x + optionBox.width / 2);

		// Drag Arts from its handle to the top.
		const target = (await listbox.locator(".select-reorder-list").getByRole("option", { name: "Politics" }).boundingBox())!;
		await handle.hover();
		await page.mouse.down();
		const startX = handleBox.x + handleBox.width / 2;
		const startY = handleBox.y + handleBox.height / 2;
		await page.mouse.move(startX, startY - 6, { steps: 3 });
		await page.mouse.move(startX, target.y + 4, { steps: 12 });
		await page.mouse.up();
		await shot(page, "reorder-subjects-dragged");

		await expect(options.nth(0)).toHaveText("Arts");
		await expect(options.nth(1)).toHaveText("Politics");
		await expect(options.nth(2)).toHaveText("Sport");
		// The drag neither toggled the option nor closed the panel.
		await expect(listbox).toBeVisible();
		await expect(arts).toHaveAttribute("aria-selected", "true");

		// A plain click on the handle does not toggle the option either.
		await arts.locator("app-select-reorder-handle").click();
		await expect(arts).toHaveAttribute("aria-selected", "true");
		await expect(listbox).toBeVisible();
		await page.keyboard.press("Escape");
		await expect(page.getByRole("listbox")).toHaveCount(0);

		// Keyboard: the panel opens with the first selected guest active; Alt+ArrowDown moves it down.
		await dialog.getByRole("tab", { name: "Guests" }).click();
		await dialog.getByRole("combobox", { name: "Guests" }).click();
		const guestOptions = page.getByRole("listbox").getByRole("option");
		await expect(guestOptions.nth(0)).toHaveText("Ann Example");
		await page.keyboard.press("Alt+ArrowDown");
		await expect(guestOptions.nth(0)).toHaveText("Bob Sample");
		await expect(guestOptions.nth(1)).toHaveText("Ann Example");
		await expect(page.getByRole("listbox")).toBeVisible();
		await expect(page.locator(".cdk-live-announcer-element")).toHaveText("Ann Example moved to position 2 of 2");
		await shot(page, "reorder-guests-keyboard");
		await page.keyboard.press("Escape");
		await expect(page.getByRole("listbox")).toHaveCount(0);

		await dialog.getByRole("button", { name: "Submit" }).click();
		await expect.poll(() => sink.body).toEqual({
			subjects: ["Arts", "Politics", "Sport"],
			guests: ["Bob Sample", "Ann Example"]
		});
	});

	test("overflowing selected subjects: drag near the panel top edge auto-scrolls the panel (#585)", async ({ page }) => {
		const many = ["Alpha", "Bravo", "Charlie", "Delta", "Echo", "Foxtrot", "Golf", "Hotel"];
		await page.route("**/subjects", (route) => json(route, many.map((name) => ({ name }))));
		await page.route("**/people", (route) => json(route, [{ id: "p1", name: "Ann Example" }]));
		await page.route("**/languages", (route) => json(route, { en: "English" }));
		await page.route(`**/newsorganisation/${outletId}/shows`, (route) => json(route, []));

		await page.route(`**/newsorganisation/${outletId}`, (route) => json(route, { id: outletId, name: "Desk", defaultSubject: "Alpha" }));
		await fakePlayable(page, `newsreport/${reportId}`, { ...report, subjects: many, guests: ["Ann Example"] }, {});
		await page.goto(`/news/${encodeURIComponent("Desk")}/${guids.toCatalogueShortId(reportId, "NewsReport")}`);
		await page.getByRole("button", { name: "News report actions" }).click();
		await page.getByRole("menuitem", { name: "Edit News Report" }).click();
		const dialog = page.locator("mat-dialog-container");
		await expect(dialog.getByRole("heading", { name: "Edit News Report" })).toBeVisible();
		await dialog.getByRole("tab", { name: "Meta" }).click();
		await dialog.getByRole("combobox", { name: "Subjects" }).click();

		const listbox = page.getByRole("listbox");
		const panel = page.locator(".mat-mdc-select-panel");
		await expect(listbox.getByRole("option")).toHaveCount(many.length);
		// Selected group alone must overflow the panel (~275px) so auto-scroll matters.
		const overflow = await panel.evaluate((el) => el.scrollHeight > el.clientHeight + 8);
		expect(overflow).toBe(true);

		const hotel = listbox.getByRole("option", { name: "Hotel" });
		await hotel.scrollIntoViewIfNeeded();
		const handle = hotel.locator("app-select-reorder-handle");
		const handleBox = (await handle.boundingBox())!;
		const panelBox = (await panel.boundingBox())!;
		const startX = handleBox.x + handleBox.width / 2;
		const startY = handleBox.y + handleBox.height / 2;
		const scrollBefore = await panel.evaluate((el) => el.scrollTop);

		await handle.hover();
		await page.mouse.down();
		await page.mouse.move(startX, startY - 4, { steps: 2 });
		// Hold the pointer near the panel's top edge so CDK auto-scrolls the registered panel upward.
		await page.mouse.move(startX, panelBox.y + 6, { steps: 8 });
		await expect.poll(async () => panel.evaluate((el) => el.scrollTop)).toBeLessThan(scrollBefore);
		// Auto-scroll alone — do not assert final order (CDK may already have sorted while pinned).
		await page.mouse.up();
		await page.keyboard.press("Escape");
		await expect(page.getByRole("listbox")).toHaveCount(0);
		await expect(dialog.getByRole("heading", { name: "Edit News Report" })).toBeVisible();
	});

	test("overflowing selected subjects: mid-drag panel scroll still drops at the right index (#585)", async ({ page }) => {
		const many = ["Alpha", "Bravo", "Charlie", "Delta", "Echo", "Foxtrot", "Golf", "Hotel"];
		await page.route("**/subjects", (route) => json(route, many.map((name) => ({ name }))));
		await page.route("**/people", (route) => json(route, [{ id: "p1", name: "Ann Example" }]));
		await page.route("**/languages", (route) => json(route, { en: "English" }));
		await page.route(`**/newsorganisation/${outletId}/shows`, (route) => json(route, []));

		await page.route(`**/newsorganisation/${outletId}`, (route) => json(route, { id: outletId, name: "Desk", defaultSubject: "Alpha" }));
		const sink: { body?: unknown } = {};
		await fakePlayable(page, `newsreport/${reportId}`, { ...report, subjects: many, guests: ["Ann Example"] }, sink);
		await page.goto(`/news/${encodeURIComponent("Desk")}/${guids.toCatalogueShortId(reportId, "NewsReport")}`);
		await page.getByRole("button", { name: "News report actions" }).click();
		await page.getByRole("menuitem", { name: "Edit News Report" }).click();
		const dialog = page.locator("mat-dialog-container");
		await expect(dialog.getByRole("heading", { name: "Edit News Report" })).toBeVisible();
		await dialog.getByRole("tab", { name: "Meta" }).click();
		await dialog.getByRole("combobox", { name: "Subjects" }).click();

		const listbox = page.getByRole("listbox");
		const panel = page.locator(".mat-mdc-select-panel");
		await expect(listbox.getByRole("option")).toHaveCount(many.length);
		// Selected group alone must overflow the panel (~275px) so scroll invalidation matters.
		const overflow = await panel.evaluate((el) => el.scrollHeight > el.clientHeight + 8);
		expect(overflow).toBe(true);

		const hotel = listbox.getByRole("option", { name: "Hotel" });
		await hotel.scrollIntoViewIfNeeded();
		const handle = hotel.locator("app-select-reorder-handle");
		const handleBox = (await handle.boundingBox())!;
		const panelBox = (await panel.boundingBox())!;
		const startX = handleBox.x + handleBox.width / 2;
		const startY = handleBox.y + handleBox.height / 2;
		// Stay clear of the auto-scroll edge so this drag does not promote Hotel via edge scroll.
		const midPanelY = panelBox.y + panelBox.height / 2;

		await handle.hover();
		await page.mouse.down();
		await page.mouse.move(startX, startY - 4, { steps: 2 });
		await page.mouse.move(startX, midPanelY, { steps: 6 });

		// Mid-drag scroll (programmatic scrollTop + synthetic scroll — not a wheel): without the panel
		// as a scrollable parent, CDK's cached positions go stale and the drop index is wrong.
		await panel.evaluate((el) => {
			el.scrollTop = 0;
			el.dispatchEvent(new Event("scroll", { bubbles: true }));
		});
		const alpha = (await listbox.getByRole("option", { name: "Alpha" }).boundingBox())!;
		await page.mouse.move(startX, alpha.y + alpha.height / 2, { steps: 10 });
		await page.mouse.up();

		await expect(listbox.getByRole("option").nth(0)).toHaveText("Hotel");
		await expect(listbox.getByRole("option").nth(1)).toHaveText("Alpha");
		await expect(listbox).toBeVisible();
		await page.keyboard.press("Escape");
		await dialog.getByRole("button", { name: "Submit" }).click();
		await expect.poll(() => (sink.body as { subjects?: string[] } | undefined)?.subjects?.[0]).toBe("Hotel");
	});
});

test.describe("film curator edit", () => {
	const filmShort = guids.toCatalogueShortId(filmId, "Film");
	const filmPath = `/film/${encodeURIComponent("One Off")}`;

	/** Opens the film dialog from the film page menu (Edit Film + Post Film). */
	async function openFromFilmPage(page: Page) {
		await page.goto(filmPath);
		await expect(page.getByRole("heading", { name: "One Off" })).toBeVisible();
		await page.getByRole("button", { name: "Film actions" }).click();
		await expect(page.getByRole("menuitem")).toHaveText([/Edit Film/, /Post Film/]);
		await page.getByRole("menuitem", { name: "Edit Film" }).click();
		const dialog = page.locator("mat-dialog-container");
		await expect(dialog.getByRole("heading", { name: "Edit Film" })).toBeVisible();
		return dialog;
	}

	test("the film page Edit opens the tabbed film dialog and PATCHes only the changed fields, never a title", async ({ page }) => {
		const sink: { body?: unknown } = {};
		await fakeLookups(page);
		await fakePlayable(page, `film/${filmId}`, film, sink);
		let podcastEpisodeGet = false;
		await page.route("**/episode/**", (route) => {
			podcastEpisodeGet = true;
			return json(route, {}, 404);
		});
		const dialog = await openFromFilmPage(page);
		await expect(dialog.getByRole("tab")).toHaveText(["Details", "Flags", "Urls", "Meta", "Images", "Trailers", "Also on YouTube", "Guests", "Identity"]);
		await expect(dialog.locator("#parent-name")).toHaveCount(0);
		const name = dialog.getByRole("textbox", { name: "Name" });
		await expect(name).toHaveValue("One Off");
		await expect(name).toBeDisabled();
		await expect(dialog.getByText("Renaming a film is done from the admin Rename screen")).toBeVisible();
		await dialog.getByRole("textbox", { name: "Publisher" }).fill("Other Pictures");
		await shot(page, "film-edit-details");
		await dialog.getByRole("tab", { name: "Flags" }).click();
		await dialog.getByRole("checkbox", { name: "Tweeted" }).uncheck();
		await dialog.getByRole("checkbox", { name: "Bluesky posted" }).uncheck();
		await shot(page, "film-edit-flags");
		await dialog.getByRole("tab", { name: "Meta" }).click();
		const release = dialog.getByRole("textbox", { name: "Release" });
		await expect(release).toHaveValue("1999");
		// The accepted formats show as a hint (a placeholder would only appear on focus); the error replaces it.
		await expect(dialog.getByText("Year (yyyy) or date (yyyy-mm-dd)")).toBeVisible();
		await release.fill("May 1999");
		await release.blur();
		await expect(dialog.getByText("A year (yyyy) or a date (yyyy-mm-dd)")).toBeVisible();
		await expect(dialog.getByText("Year (yyyy) or date (yyyy-mm-dd)")).toBeHidden();
		await expect(dialog.getByRole("button", { name: "Submit" })).toBeDisabled();
		await release.fill("1999-05-01");
		await dialog.getByRole("combobox", { name: "Subjects" }).click();
		await page.getByRole("option", { name: "Film", exact: true }).click();
		await page.keyboard.press("Escape");
		await expect(page.getByRole("listbox")).toHaveCount(0);
		await shot(page, "film-edit-meta");
		await dialog.getByRole("tab", { name: "Guests" }).click();
		await dialog.getByRole("combobox", { name: "Guests" }).click();
		await page.getByRole("option", { name: "Bob Sample" }).click();
		await page.keyboard.press("Escape");
		await expect(page.getByRole("listbox")).toHaveCount(0);
		await shot(page, "film-edit-guests");
		await dialog.getByRole("tab", { name: "Identity" }).click();
		const imdb = dialog.getByRole("textbox", { name: "IMDb id", exact: true });
		await expect(imdb).toHaveValue("tt0000002");
		await expect(dialog.getByRole("textbox", { name: "TheTVDB id" })).toHaveCount(0);
		await imdb.fill("tt0000009");
		await shot(page, "film-edit-identity");
		await dialog.getByRole("button", { name: "Submit" }).click();
		await expect.poll(() => sink.body).toEqual({
			release: "1999-05-01",
			tweeted: false,
			blueskyPosted: false,
			subjects: ["Arts", "Film"],
			guests: ["Ann Example", "Bob Sample"],
			publisher: "Other Pictures",
			imdbId: "tt0000009"
		});
		await expect(page.getByText("Film updated")).toBeVisible();
		expect(podcastEpisodeGet).toBe(false);
	});

	test("an untouched film dialog says No change and sends nothing", async ({ page }) => {
		const sink: { body?: unknown } = {};
		await fakeLookups(page);
		await fakePlayable(page, `film/${filmId}`, film, sink);
		const dialog = await openFromFilmPage(page);
		await dialog.getByRole("button", { name: "Submit" }).click();
		await expect(page.getByText("No change")).toBeVisible();
		expect(sink.body).toBeUndefined();
	});

	test("the review page film row has the curator menu; Edit Film opens the film dialog and saves via PATCH /film", async ({ page }) => {
		const sink: { body?: unknown } = {};
		await fakeLookups(page);
		await fakePlayable(page, `film/${filmId}`, film, sink);
		const row = {
			id: filmId, title: "One Off", displayTitle: "One Off", description: "Synthetic", posted: false, tweeted: false, ignored: false, removed: false,
			explicit: false, release: "1999-01-01T00:00:00Z", duration: "01:42:00", subjects: ["Arts"],
			contentKind: "Film", slug: "One Off", path: filmPath
		};
		let podcastPatch = false;
		await page.route(`**/episode/${filmId}`, (route) => json(route, row));
		await page.route("**/episode/*/*", (route) => {
			podcastPatch = true;
			return json(route, {}, 404);
		});
		await page.goto(`/episodes/${encodeURIComponent(JSON.stringify([filmId]))}`);
		// The API path is already encoded: the row link must not encode it again (%2520).
		await expect(page.locator("mat-card-title a")).toHaveAttribute("href", filmPath);
		// Review film row uses app-curator-film-card (kind-specific overflow label).
		await page.getByRole("button", { name: "Film actions" }).click();
		// Curator-only e2e role: Edit Film + Post Film (Delete Film needs Admin).
		await expect(page.getByRole("menuitem")).toHaveText([/Edit Film/, /Post Film/]);
		await page.getByRole("menuitem", { name: "Edit Film" }).click();
		const dialog = page.locator("mat-dialog-container");
		await expect(dialog.getByRole("heading", { name: "Edit Film" })).toBeVisible();
		await dialog.getByRole("tab", { name: "Flags" }).click();
		await dialog.getByRole("checkbox", { name: "Ignored" }).check();
		await dialog.getByRole("button", { name: "Submit" }).click();
		await expect.poll(() => sink.body).toEqual({ ignored: true });
		await expect(page.getByText("Film updated")).toBeVisible();
		expect(podcastPatch).toBe(false);
	});

	test("a toolbar film submit shows Review + Edit; Edit opens the film dialog and Review opens the review list for the film id", async ({ page }) => {
		test.slow(); // submit → snackbar → dialog → save → Review → page load: several serial round trips.
		const sink: { body?: unknown } = {};
		await fakeLookups(page);
		await fakePlayable(page, `film/${filmId}`, film, sink);
		const row = {
			id: filmId, title: "One Off", displayTitle: "One Off", description: "Synthetic", posted: false, tweeted: false, ignored: false, removed: false,
			explicit: false, release: "1999-01-01T00:00:00Z", duration: "01:42:00", subjects: ["Arts"],
			contentKind: "Film", slug: "One Off", path: filmPath
		};
		await page.route(`**/episode/${filmId}`, (route) => json(route, row));
		await page.route("**/submit", (route) =>
			json(
				route,
				{ success: { episode: "Created", podcast: "NotCreated", contentKind: "Film", playableId: filmId } },
				200,
				{ "X-Origin": "true", "Access-Control-Expose-Headers": "X-Origin" }
			));
		await page.goto("/");
		await page.getByRole("img", { name: "Add Podcast" }).click();
		const add = page.locator("mat-dialog-container");
		await expect(add.getByRole("heading", { name: "Add Podcast" })).toBeVisible();
		await add.getByPlaceholder("Podcast Url").fill("https://www.youtube.com/watch?v=abc123def45");
		await add.getByRole("button", { name: "Save" }).click();
		const snack = page.locator("app-submit-url-origin-response-snackbar");
		await expect(snack.getByRole("button")).toHaveText(["Review", "Edit"]);
		await shot(page, "film-snackbar-review-edit");
		await snack.getByRole("button", { name: "Edit" }).click();
		const dialog = page.locator("mat-dialog-container");
		await expect(dialog.getByRole("heading", { name: "Edit Film" })).toBeVisible();
		await dialog.getByRole("tab", { name: "Flags" }).click();
		await dialog.getByRole("checkbox", { name: "Explicit" }).check();
		await dialog.getByRole("button", { name: "Submit" }).click();
		await expect.poll(() => sink.body).toEqual({ explicit: true });
		await page.getByRole("button", { name: "Review" }).click();
		await expect(page).toHaveURL(new RegExp(`/episodes/${encodeURIComponent(JSON.stringify([filmId]))}$`));
		// Curator film card (displayTitle from GET /episode/{id}); actions prove the review row rendered.
		await expect(page.getByRole("button", { name: "Film actions" })).toBeVisible();
	});
});
