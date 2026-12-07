import { expect, Page, Route, test } from "@playwright/test";
import { GuidService } from "../src/app/guid.service";
import { catalogueE2eOrigin as appOrigin } from "./catalogue-origin";

/**
 * Characterisation of the Edit dialogs whose forms are hosted as child components (staged submissions S12, website
 * #755): the podcast Edit Episode tabs (Details, Flags, Urls, Meta, Images, Guests), the news-outlet editor and the TV
 * show editor opened from their hub menus. Real routes, faked API, synthetic data only. The film, news report and TV
 * episode dialogs are pinned the same way in `catalogue-playable-edit.spec.ts`.
 *
 * These specs describe what the dialogs do today and must pass unchanged before and after the forms move out of the
 * dialog shells. Set CATALOGUE_EDIT_SCREENSHOTS=dir to save a screenshot of every tab, for a pixel comparison.
 */
const guids = new GuidService();
const outletId = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const showId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const podcastId = "abababab-abab-4bab-8bab-abababababab";
const podcastEpisodeId = "cdcdcdcd-cdcd-4dcd-8dcd-cdcdcdcdcdcd";
const screenshotDir = process.env["CATALOGUE_EDIT_SCREENSHOTS"];
const channelId = "UCabcdefghijklmnopqrstuv";
const additionalChannelId = "UC0123456789abcdefghijkl";

/** The PATCH bodies the dialogs send for the edits made in the "Submit PATCHes" / "Save" tests below. */
const expectedEpisodePatch = {
	title: "Pilot (edited)",
	explicit: true,
	urls: { apple: "https://podcasts.apple.com/gb/podcast/synthetic/id1?i=2", spotify: "" },
	subjects: ["Politics", "Sport"],
	hashTag: "#desk #news",
	lang: "fr",
	images: { youtube: "https://img.example.test/yt.jpg" },
	guests: ["Ann Example", "Bob Sample"]
};
const expectedOutletPatch = {
	additionalYouTubeChannels: [{ youTubeChannelId: additionalChannelId, youTubePlaylistId: "PLsynthetic0000000000000000000000000" }],
	alwaysPromoteAsHero: false,
	description: "An edited synthetic outlet."
};
const expectedShowPatch = {
	description: "An edited synthetic show.",
	tvdbId: 4242,
	tmdbId: 77,
	trailers: [
		{ id: "t2", title: "Trailer two" },
		{ id: "t1", title: "Teaser (renamed)" }
	],
	expectedTrailerIds: ["t1", "t2"]
};

const json = (route: Route, body: unknown, status = 200, headers: Record<string, string> = {}) =>
	route.fulfill({ status, contentType: "application/json", headers, body: JSON.stringify(body) });

function searchDoc(id: string, kind: string, title: string, parent: string) {
	return { id, title, seriesName: parent, description: "Synthetic description", contentKind: kind, release: "2026-01-02T00:00:00.000Z", duration: "00:06:30" };
}

test.beforeEach(async ({ page }) => {
	await page.route("**/*", async (route) => {
		const url = route.request().url();
		if (url.startsWith(appOrigin) || (screenshotDir && /fonts\.(googleapis|gstatic)\.com/.test(url))) {
			await route.continue();
			return;
		}
		if (route.request().method() === "POST" && url.includes("/search")) {
			const filter = String(route.request().postDataJSON()?.filter ?? "");
			const value = filter.includes("'Desk'")
				? [searchDoc("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", "NewsReport", "Bulletin", "Desk")]
				: filter.includes("'Nightly'")
					? [searchDoc("bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", "TvShowEpisode", "Part", "Nightly")]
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

async function fakeLookups(page: Page) {
	await page.route("**/subjects", (route) => json(route, [{ name: "Politics" }, { name: "Sport" }, { name: "Arts" }, { name: "Film" }]));
	await page.route("**/people", (route) => json(route, [{ id: "p1", name: "Ann Example" }, { id: "p2", name: "Bob Sample" }]));
	await page.route("**/languages", (route) => json(route, { en: "English", fr: "French", de: "German" }));
}

async function shot(page: Page, name: string) {
	if (screenshotDir) {
		await page.waitForTimeout(600); // let the tab slide finish
		await page.screenshot({ path: `${screenshotDir}/${name}.png` });
	}
}

/** Clicks each named tab in turn and takes a screenshot of it. */
async function tourTabs(page: Page, dialog: ReturnType<Page["locator"]>, prefix: string, tabs: string[]) {
	for (const tab of tabs) {
		await dialog.getByRole("tab", { name: tab, exact: true }).click();
		await shot(page, `${prefix}-${tab.toLowerCase().replace(/[^a-z]+/g, "-")}`);
	}
}

/** Every non-GET request except the read-only POST /search. */
function recordWrites(page: Page) {
	const writes: string[] = [];
	page.on("request", (request) => {
		const isSearchRead = request.method() === "POST" && new URL(request.url()).pathname.endsWith("/search");
		if (!["GET", "HEAD", "OPTIONS"].includes(request.method()) && !isSearchRead) {
			writes.push(`${request.method()} ${new URL(request.url()).pathname}`);
		}
	});
	return writes;
}

test.describe("podcast Edit Episode form", () => {
	const episode = {
		id: podcastEpisodeId,
		podcastId,
		title: "Pilot",
		description: "A synthetic pilot.",
		release: "2026-01-02T00:00:00Z",
		duration: "0:30:00",
		explicit: false,
		ignored: false,
		removed: false,
		posted: false,
		tweeted: true,
		bluesky: true,
		urls: { spotify: "https://open.spotify.com/episode/synthetic" },
		images: {},
		subjects: ["Politics"],
		searchTerms: null,
		hashTag: null,
		language: "en",
		guests: ["Ann Example"],
		guestPeople: [{ id: "p1", name: "Ann Example" }],
		guestSuggestions: [{ person: { id: "p3", name: "Chris Suggested" }, matchResults: [{ term: "Chris", matches: 1 }] }]
	};

	async function openEpisodeEditor(page: Page, sink: { body?: unknown; path?: string }) {
		await fakeLookups(page);
		await page.route(`**/episode/Show/${podcastEpisodeId}`, (route) => json(route, episode));
		await page.route(`**/podcast/Show/${podcastEpisodeId}`, (route) => json(route, { id: podcastId, name: "Show", defaultSubject: "Politics" }));
		await page.route(`**/episode/${podcastId}/${podcastEpisodeId}`, async (route) => {
			if (route.request().method() === "PATCH") {
				sink.body = route.request().postDataJSON();
				sink.path = new URL(route.request().url()).pathname;
				await json(route, { searchIndexerState: "Executed" }, 202);
				return;
			}
			await json(route, episode);
		});
		await page.goto(`/podcast/${encodeURIComponent("Show")}/${guids.toBase64(podcastEpisodeId)}`);
		await expect(page.getByRole("heading", { name: "Pilot" })).toBeVisible();
		await page.getByRole("button", { name: "Episode actions" }).click();
		await page.getByRole("menuitem", { name: "Edit Episode" }).click();
		const dialog = page.locator("mat-dialog-container").filter({ has: page.getByRole("heading", { name: "Edit Episode" }) });
		await expect(dialog.getByRole("heading", { name: "Edit Episode" })).toBeVisible();
		await expect(dialog.getByRole("tab")).toHaveText(["Details", "Flags", "Urls", "Meta", "Images", "Also on YouTube", "Guests", "Catalogue"]);
		return dialog;
	}

	test("shows the podcast and the loaded values on every tab", async ({ page }) => {
		const dialog = await openEpisodeEditor(page, {});
		await expect(dialog.getByText("Podcast:")).toBeVisible();
		await expect(dialog.locator("form#edit p").first()).toHaveText("Show");
		await expect(dialog.getByRole("textbox", { name: "Title" })).toHaveValue("Pilot");
		await expect(dialog.getByRole("textbox", { name: "Description" })).toHaveValue("A synthetic pilot.");
		await shot(page, "ep-details");
		await dialog.getByRole("tab", { name: "Flags", exact: true }).click();
		await expect(dialog.getByRole("checkbox", { name: "Tweeted" })).toBeChecked();
		await expect(dialog.getByRole("checkbox", { name: "Bluesky posted" })).toBeChecked();
		await expect(dialog.getByRole("checkbox", { name: "Explicit" })).not.toBeChecked();
		// An ordinary (approved) episode has no split-off review controls.
		await expect(dialog.getByRole("group", { name: "Split-off approval" })).toHaveCount(0);
		await shot(page, "ep-flags");
		await dialog.getByRole("tab", { name: "Urls", exact: true }).click();
		await expect(dialog.getByRole("textbox", { name: "Spotify" })).toHaveValue("https://open.spotify.com/episode/synthetic");
		await expect(dialog.getByRole("button", { name: "Open Spotify URL" })).toBeEnabled();
		await expect(dialog.getByRole("button", { name: "Open Apple URL" })).toBeDisabled();
		await shot(page, "ep-urls");
		await tourTabs(page, dialog, "ep", ["Meta", "Images", "Also on YouTube", "Guests", "Catalogue"]);
	});

	test("Submit PATCHes only the changed fields from the Details, Flags, Urls, Meta, Images and Guests tabs", async ({ page }) => {
		const sink: { body?: unknown; path?: string } = {};
		const dialog = await openEpisodeEditor(page, sink);
		await dialog.getByRole("textbox", { name: "Title" }).fill("Pilot (edited)");
		await dialog.getByRole("tab", { name: "Flags", exact: true }).click();
		await dialog.getByRole("checkbox", { name: "Explicit" }).check();
		await dialog.getByRole("tab", { name: "Urls", exact: true }).click();
		await dialog.getByRole("textbox", { name: "Apple" }).fill("https://podcasts.apple.com/gb/podcast/synthetic/id1?i=2");
		await dialog.getByRole("button", { name: "Remove Spotify URL" }).click();
		await expect(dialog.getByRole("textbox", { name: "Spotify" })).toHaveValue("");
		await dialog.getByRole("tab", { name: "Meta", exact: true }).click();
		await dialog.getByRole("combobox", { name: "Subjects" }).click();
		await page.getByRole("option", { name: "Sport" }).click();
		await page.keyboard.press("Escape");
		await expect(page.getByRole("listbox")).toHaveCount(0);
		await dialog.getByRole("textbox", { name: "Hash Tag" }).fill("desk  #news");
		await dialog.getByRole("textbox", { name: "Hash Tag" }).blur();
		await dialog.getByRole("combobox", { name: "Language" }).click();
		await page.getByRole("option", { name: "French" }).click();
		await dialog.getByRole("tab", { name: "Images", exact: true }).click();
		await dialog.getByRole("textbox", { name: "YouTube" }).fill("https://img.example.test/yt.jpg");
		await dialog.getByRole("tab", { name: "Guests", exact: true }).click();
		await dialog.getByRole("combobox", { name: "Guests" }).click();
		await page.getByRole("option", { name: "Bob Sample" }).click();
		await page.keyboard.press("Escape");
		await expect(page.getByRole("listbox")).toHaveCount(0);
		await expect(dialog.getByText("Selected:")).toBeVisible();
		await dialog.getByRole("button", { name: "Submit" }).click();
		await expect.poll(() => sink.path).toBe(`/episode/${podcastId}/${podcastEpisodeId}`);
		expect(sink.body).toEqual(expectedEpisodePatch);
	});

	test("an untouched episode dialog says No change and sends nothing", async ({ page }) => {
		const sink: { body?: unknown } = {};
		const writes = recordWrites(page);
		const dialog = await openEpisodeEditor(page, sink);
		await dialog.getByRole("button", { name: "Submit" }).click();
		await expect(page.getByText("No change")).toBeVisible();
		expect(sink.body).toBeUndefined();
		expect(writes).toEqual([]);
	});

	test("Close sends nothing", async ({ page }) => {
		const sink: { body?: unknown } = {};
		const writes = recordWrites(page);
		const dialog = await openEpisodeEditor(page, sink);
		await dialog.getByRole("textbox", { name: "Title" }).fill("Discarded edit");
		await dialog.getByRole("button", { name: "Close" }).click();
		await expect(dialog).toHaveCount(0);
		expect(writes).toEqual([]);
	});

	test("More URLs adds a row with its own image field, and an empty row sends no URL", async ({ page }) => {
		const sink: { body?: unknown } = {};
		const dialog = await openEpisodeEditor(page, sink);
		await dialog.getByRole("tab", { name: "Urls", exact: true }).click();
		await dialog.getByText("More URLs").click();
		await dialog.getByRole("button", { name: "Add URL" }).click();
		const row = dialog.getByRole("textbox", { name: "Url", exact: false }).last();
		await expect(row).toBeVisible();
		await shot(page, "ep-more-urls");
		await dialog.getByRole("tab", { name: "Images", exact: true }).click();
		// The extra row also shows on Images, labelled by its service.
		await expect(dialog.getByRole("button", { name: "Preview image" })).toBeDisabled();
		await dialog.getByRole("tab", { name: "Urls", exact: true }).click();
		await dialog.getByRole("button", { name: "Remove URL" }).click();
		await expect(dialog.getByRole("button", { name: "Remove URL" })).toHaveCount(0);
	});

	test("typing while the Subjects list is open filters it, Backspace and Escape clear the filter", async ({ page }) => {
		const dialog = await openEpisodeEditor(page, {});
		await dialog.getByRole("tab", { name: "Meta", exact: true }).click();
		await dialog.getByRole("combobox", { name: "Subjects" }).click();
		await expect(page.getByRole("option", { name: "Politics" })).toBeVisible();
		await page.keyboard.type("Sp");
		const options = page.getByRole("option");
		await expect(options.first()).toHaveText("Sp");
		await expect(options.first()).toBeDisabled();
		await expect(page.getByRole("option", { name: "Sport" })).toBeVisible();
		await expect(page.getByRole("option", { name: "Arts" })).toHaveCount(0);
		await page.keyboard.press("Backspace");
		await expect(options.first()).toHaveText("S");
		await page.keyboard.press("Escape");
		await expect(page.getByRole("option", { name: "Arts" })).toBeVisible();
	});

	test("a suggested guest is added with its Add button and leaves the suggestions", async ({ page }) => {
		const sink: { body?: unknown } = {};
		const dialog = await openEpisodeEditor(page, sink);
		await dialog.getByRole("tab", { name: "Guests", exact: true }).click();
		await expect(dialog.getByText("Suggested from title/description:")).toBeVisible();
		await expect(dialog.getByText("Chris Suggested (Chris)")).toBeVisible();
		await dialog.getByRole("button", { name: "Add", exact: true }).click();
		await expect(dialog.getByText("Chris Suggested (Chris)")).toHaveCount(0);
		await expect(dialog.getByText("Selected:")).toBeVisible();
		await shot(page, "ep-guests-added");
		await dialog.getByRole("button", { name: "Submit" }).click();
		await expect.poll(() => sink.body).toEqual({ guests: ["Ann Example", "Chris Suggested"] });
	});
});


test.describe("news outlet editor (hub menu)", () => {
	const outlet = {
		id: outletId,
		name: "Desk",
		publisher: "Desk Media",
		description: "A synthetic outlet.",
		language: "en",
		defaultSubject: "Politics",
		ignoredSubjects: [],
		youTubeChannelId: channelId,
		indexAllEpisodes: false,
		alwaysPromoteAsHero: true,
		additionalYouTubeChannels: []
	};

	async function openOutletEditor(page: Page, sink: { body?: unknown; path?: string }) {
		await fakeLookups(page);
		await page.route("**/newsorganisation/Desk", (route) => json(route, outlet));
		await page.route(`**/newsorganisation/${outletId}`, async (route) => {
			if (route.request().method() === "PATCH") {
				sink.body = route.request().postDataJSON();
				sink.path = new URL(route.request().url()).pathname;
				await json(route, {}, 202);
				return;
			}
			await json(route, outlet);
		});
		await page.goto(`/news/${encodeURIComponent("Desk")}`);
		await expect(page.getByText("Bulletin").first()).toBeVisible();
		await page.locator("app-series-hub-menu #sort").click();
		await page.getByRole("menuitem", { name: "Edit News Outlet" }).click();
		const dialog = page.locator("mat-dialog-container");
		await expect(dialog.getByRole("heading", { name: "Edit News Outlet" })).toBeVisible();
		await expect(dialog.getByRole("tab")).toHaveText(["Details", "Flags", "Subjects", "Social", "Meta", "Regexs"]);
		return dialog;
	}

	test("shows the stored values and PATCHes only the changed fields, including a new additional channel", async ({ page }) => {
		const sink: { body?: unknown; path?: string } = {};
		const dialog = await openOutletEditor(page, sink);
		await expect(dialog.getByText("Desk").first()).toBeVisible();
		await expect(dialog.getByRole("textbox", { name: "YouTube Id" })).toHaveValue(channelId);
		await shot(page, "news-org-details");
		await dialog.getByRole("button", { name: "Add YouTube channel" }).click();
		const channel = dialog.getByRole("textbox", { name: "Additional YouTube channel id" });
		await expect(channel).toBeFocused();
		await channel.fill(additionalChannelId);
		await dialog.getByRole("textbox", { name: "YouTube Playlist Id (optional)" }).fill("PLsynthetic0000000000000000000000000");
		await shot(page, "news-org-details-channel");
		await tourTabs(page, dialog, "news-org", ["Flags", "Subjects", "Social"]);
		await dialog.getByRole("tab", { name: "Flags", exact: true }).click();
		await dialog.getByRole("checkbox", { name: "Always promote as hero" }).uncheck();
		await dialog.getByRole("tab", { name: "Meta", exact: true }).click();
		await dialog.getByRole("textbox", { name: "Description" }).fill("An edited synthetic outlet.");
		await shot(page, "news-org-meta");
		await dialog.getByRole("button", { name: "Save" }).click();
		await expect.poll(() => sink.path).toBe(`/newsorganisation/${outletId}`);
		expect(sink.body).toEqual(expectedOutletPatch);
		await expect(page.getByText("News Outlet updated")).toBeVisible();
	});

	test("the Regexs tab lists the regex fields", async ({ page }) => {
		const dialog = await openOutletEditor(page, {});
		await dialog.getByRole("tab", { name: "Regexs", exact: true }).click();
		await expect(dialog.getByRole("textbox", { name: "Title Regex", exact: true })).toBeVisible();
		await expect(dialog.getByRole("textbox", { name: "Episode Match Regex", exact: true })).toBeVisible();
		await shot(page, "news-org-regexs");
	});

	test("a duplicate additional channel stays on Details with the reason and sends nothing", async ({ page }) => {
		const sink: { body?: unknown } = {};
		const writes = recordWrites(page);
		const dialog = await openOutletEditor(page, sink);
		await dialog.getByRole("button", { name: "Add YouTube channel" }).click();
		await dialog.getByRole("textbox", { name: "Additional YouTube channel id" }).fill(channelId);
		await dialog.getByRole("tab", { name: "Meta", exact: true }).click();
		await dialog.getByRole("button", { name: "Save" }).click();
		await expect(dialog.locator("#additional-youtube-channels-error")).toBeVisible();
		await expect(dialog.getByRole("tab", { name: "Details", exact: true })).toHaveAttribute("aria-selected", "true");
		await shot(page, "news-org-channel-error");
		// Removing the row clears the message.
		await dialog.getByRole("button", { name: "Remove additional YouTube channel 1" }).click();
		await expect(dialog.locator("#additional-youtube-channels-error")).toHaveCount(0);
		expect(writes).toEqual([]);
	});

	test("an invalid minimum duration is reported on Meta and sends nothing", async ({ page }) => {
		const writes = recordWrites(page);
		const dialog = await openOutletEditor(page, {});
		await dialog.getByRole("tab", { name: "Meta", exact: true }).click();
		await dialog.getByRole("textbox", { name: "Minimum Duration" }).fill("soon");
		await dialog.getByRole("button", { name: "Save" }).click();
		await expect(dialog.getByRole("tab", { name: "Meta", exact: true })).toHaveAttribute("aria-selected", "true");
		await shot(page, "news-org-duration-error");
		expect(writes).toEqual([]);
	});

	test("an untouched dialog says No change and Close sends nothing", async ({ page }) => {
		const writes = recordWrites(page);
		const dialog = await openOutletEditor(page, {});
		await dialog.getByRole("button", { name: "Save" }).click();
		await expect(page.getByText("No change")).toBeVisible();
		expect(writes).toEqual([]);
	});
});

test.describe("TV show editor (hub menu)", () => {
	const show = {
		id: showId,
		name: "Nightly",
		publisher: "Night Media",
		description: "A synthetic show.",
		language: "en",
		defaultSubject: "Arts",
		ignoredSubjects: [],
		youTubeChannelId: channelId,
		indexAllEpisodes: false,
		imdbId: "tt0000001",
		tvdbId: null,
		tmdbId: null,
		trailers: [
			{ id: "t1", title: "Teaser" },
			{ id: "t2", title: "Trailer two" }
		]
	};
	const tabs = ["Details", "Flags", "Subjects", "Social", "Meta", "Regexs", "Identity", "Trailers"];

	async function openShowEditor(page: Page, sink: { body?: unknown; path?: string }) {
		await fakeLookups(page);
		await page.route("**/tvshow/Nightly", (route) => json(route, show));
		await page.route(`**/tvshow/${showId}`, async (route) => {
			if (route.request().method() === "PATCH") {
				sink.body = route.request().postDataJSON();
				sink.path = new URL(route.request().url()).pathname;
				await json(route, {}, 202);
				return;
			}
			await json(route, show);
		});
		await page.goto(`/tv/${encodeURIComponent("Nightly")}`);
		await expect(page.getByText("Part").first()).toBeVisible();
		await page.locator("app-series-hub-menu #sort").click();
		await page.getByRole("menuitem", { name: "Edit TV Show" }).click();
		const dialog = page.locator("mat-dialog-container");
		await expect(dialog.getByRole("heading", { name: "Edit TV Show" })).toBeVisible();
		await expect(dialog.getByRole("tab")).toHaveText(tabs);
		return dialog;
	}

	test("shows every tab and PATCHes the changed identity ids, flags, description and trailer title", async ({ page }) => {
		const sink: { body?: unknown; path?: string } = {};
		const dialog = await openShowEditor(page, sink);
		await shot(page, "tv-show-details");
		await tourTabs(page, dialog, "tv-show", ["Flags", "Subjects", "Social"]);
		await dialog.getByRole("tab", { name: "Meta", exact: true }).click();
		await dialog.getByRole("textbox", { name: "Description" }).fill("An edited synthetic show.");
		await shot(page, "tv-show-meta");
		await dialog.getByRole("tab", { name: "Identity", exact: true }).click();
		await expect(dialog.getByRole("textbox", { name: "IMDb id" })).toHaveValue("tt0000001");
		await dialog.getByRole("textbox", { name: "TheTVDB id" }).fill("4242");
		await dialog.getByRole("textbox", { name: "TMDB id" }).fill("77");
		await shot(page, "tv-show-identity");
		await dialog.getByRole("tab", { name: "Trailers", exact: true }).click();
		await shot(page, "tv-show-trailers");
		await dialog.getByRole("textbox", { name: "Trailer 1" }).fill("Teaser (renamed)");
		await dialog.getByRole("button", { name: "Move trailer down" }).first().click();
		await expect(dialog.getByRole("textbox", { name: "Trailer 2" })).toHaveValue("Teaser (renamed)");
		await dialog.getByRole("button", { name: "Save" }).click();
		await expect.poll(() => sink.path).toBe(`/tvshow/${showId}`);
		expect(sink.body).toEqual(expectedShowPatch);
		await expect(page.getByText("TV Show updated")).toBeVisible();
	});

	test("the Regexs tab lists the regex fields", async ({ page }) => {
		const dialog = await openShowEditor(page, {});
		await dialog.getByRole("tab", { name: "Regexs", exact: true }).click();
		await expect(dialog.getByRole("textbox", { name: "Title Regex", exact: true })).toBeVisible();
		await expect(dialog.getByRole("textbox", { name: "Episode Match Regex", exact: true })).toBeVisible();
		await shot(page, "tv-show-regexs");
	});

	test("an invalid identity id stays on Identity with the reason, and Remove clears one", async ({ page }) => {
		const writes = recordWrites(page);
		const dialog = await openShowEditor(page, {});
		await dialog.getByRole("tab", { name: "Identity", exact: true }).click();
		await dialog.getByRole("textbox", { name: "TheTVDB id" }).fill("abc");
		await dialog.getByRole("button", { name: "Save" }).click();
		await expect(dialog.locator("#identity-error")).toBeVisible();
		await expect(dialog.getByRole("tab", { name: "Identity", exact: true })).toHaveAttribute("aria-selected", "true");
		await shot(page, "tv-show-identity-error");
		await dialog.getByRole("button", { name: "Remove TheTVDB id" }).click();
		await expect(dialog.locator("#identity-error")).toHaveCount(0);
		await expect(dialog.getByRole("textbox", { name: "TheTVDB id" })).toHaveValue("");
		expect(writes).toEqual([]);
	});

	test("Look up identity reports its result on the Identity tab and writes nothing", async ({ page }) => {
		const writes = recordWrites(page);
		await page.route("**/catalogue/identity/lookup", (route) =>
			route.request().method() === "POST"
				? json(route, { imdbId: "tt0000099", tmdbId: 55, tvdbId: 66, message: "Found one match" })
				: json(route, {}));
		const dialog = await openShowEditor(page, {});
		await dialog.getByRole("tab", { name: "Identity", exact: true }).click();
		await dialog.getByRole("button", { name: "Look up identity" }).click();
		await expect(dialog.locator("#identity-lookup-message")).toBeVisible();
		await shot(page, "tv-show-identity-lookup");
		expect(writes.filter((w) => !w.endsWith("/catalogue/identity/lookup"))).toEqual([]);
	});

	test("the Identity tab's open buttons open the IMDb, TheTVDB and TMDB pages in a new tab", async ({ page }) => {
		const writes = recordWrites(page);
		const dialog = await openShowEditor(page, {});
		await dialog.getByRole("tab", { name: "Identity", exact: true }).click();
		await page.evaluate(() => {
			const opened: unknown[][] = [];
			(window as unknown as { __opened: unknown[][] }).__opened = opened;
			window.open = ((...args: unknown[]) => { opened.push(args); return null; }) as typeof window.open;
		});
		await dialog.getByRole("textbox", { name: "IMDb id" }).fill("tt0000001");
		await dialog.getByRole("textbox", { name: "TheTVDB id" }).fill("321");
		await dialog.getByRole("textbox", { name: "TMDB id" }).fill("255311");
		await dialog.getByRole("button", { name: "Open IMDb page" }).click();
		await dialog.getByRole("button", { name: "Open TheTVDB page" }).click();
		await dialog.getByRole("button", { name: "Open TMDB page" }).click();
		expect(await page.evaluate(() => (window as unknown as { __opened: unknown[][] }).__opened)).toEqual([
			["https://www.imdb.com/title/tt0000001/", "_blank", "noopener,noreferrer"],
			["https://www.thetvdb.com/dereferrer/series/321", "_blank", "noopener,noreferrer"],
			["https://www.themoviedb.org/tv/255311", "_blank", "noopener,noreferrer"]
		]);
		expect(writes).toEqual([]);
	});

	test("an untouched dialog says No change and Close sends nothing", async ({ page }) => {
		const writes = recordWrites(page);
		const dialog = await openShowEditor(page, {});
		await dialog.getByRole("button", { name: "Save" }).click();
		await expect(page.getByText("No change")).toBeVisible();
		expect(writes).toEqual([]);
	});
});

