import { expect, Page, Route, test } from "@playwright/test";
import { catalogueE2eOrigin as appOrigin } from "./catalogue-origin";

/**
 * Discovery identity holds (website #780, RPP #1703): a video from a channel shared by several podcasts waits on the
 * Discovery page for the curator's choice. Real routes, faked API, synthetic data only. Resolve and Dismiss answer an
 * empty 202; the page then GETs the holds and the Discovery list again and binds those bodies.
 */
const holdOne = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const holdTwo = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const podcastA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const podcastB = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const channel = "UCsharedchannel000000001";

type Hold = Record<string, unknown>;

function hold(id: string, over: Hold = {}): Hold {
	return {
		id,
		discoveryResultsDocumentId: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
		createdUtc: "2026-12-18T10:00:00Z",
		videoUrl: "https://www.youtube.com/watch?v=synthetic0001",
		title: `Synthetic video ${id.slice(0, 2)}`,
		thumbnailUrl: "https://i.ytimg.com/vi/synthetic0001/hqdefault.jpg",
		channelId: channel,
		channelTitle: "Shared Channel",
		candidates: [{ podcastId: podcastA, name: "Alpha Show" }, { podcastId: podcastB, name: "Beta Show" }],
		...over
	};
}

type Fake = {
	/** The open holds. A resolve or dismiss that answers 202 closes the hold, so the next GET no longer lists it. */
	open: Hold[];
	resolveStatus?: number;
	dismissStatus?: number;
};

type Sink = { holdLists: number; discoveryLists: number; resolves: { id: string; body: unknown }[]; dismisses: string[]; patches: unknown[] };

const json = (route: Route, body: unknown, status = 200) =>
	route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });

async function signIn(page: Page, roles: string[]) {
	await page.addInitScript((signedRoles) => {
		(globalThis as { __E2E_CURATOR__?: boolean }).__E2E_CURATOR__ = true;
		(globalThis as { __E2E_ROLES__?: string[] }).__E2E_ROLES__ = signedRoles;
	}, roles);
}

async function fakeApi(page: Page, fake: Fake): Promise<Sink> {
	let open = [...fake.open];
	const sink: Sink = { holdLists: 0, discoveryLists: 0, resolves: [], dismisses: [], patches: [] };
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
		if (method === "GET" && path === "/discovery-curation/holds") {
			sink.holdLists++;
			await json(route, { count: open.length, holds: open });
			return;
		}
		const command = /^\/discovery-curation\/holds\/([^/]+)\/(resolve|dismiss)$/.exec(path);
		if (method === "POST" && command) {
			const [, id, action] = command;
			if (action === "resolve") {
				sink.resolves.push({ id, body: request.postDataJSON() });
				const status = fake.resolveStatus ?? 202;
				if (status === 202) {
					open = open.filter((h) => h["id"] !== id);
				}
				await route.fulfill({ status, contentType: "application/json", body: status === 202 ? "" : "{}" });
			} else {
				sink.dismisses.push(id);
				const status = fake.dismissStatus ?? 202;
				if (status === 202) {
					open = open.filter((h) => h["id"] !== id);
				}
				await route.fulfill({ status, contentType: "application/json", body: status === 202 ? "" : "{}" });
			}
			return;
		}
		if (path.startsWith("/discovery-curation/session")) {
			await json(route, { includedDocumentIds: [], pendingDocumentIds: [], selectedResultIds: [], votesByResultId: {}, presence: {}, rev: 1, updatedAt: "2026-12-18T10:00:00Z" });
			return;
		}
		if (method === "GET" && path === "/discovery-info") {
			await json(route, { documentCount: 0 });
			return;
		}
		if (method === "GET" && path === "/discovery-curation") {
			sink.discoveryLists++;
			await json(route, { results: [], ids: [], hiddenCount: 0 });
			return;
		}
		if (method === "GET" && path === `/podcast/${podcastA}`) {
			await json(route, { id: podcastA, name: "Alpha Show", youTubeChannelId: channel, youTubePlaylistId: "" });
			return;
		}
		if (method === "PATCH" && path === `/podcast/${podcastA}`) {
			sink.patches.push(request.postDataJSON());
			await route.fulfill({ status: 202, body: "" });
			return;
		}
		await json(route, {});
	});
	return sink;
}

async function openDiscovery(page: Page) {
	await page.goto("/discovery");
	await expect(page.locator("app-discovery-api")).toBeVisible();
}

const cards = (page: Page) => page.locator(".identity-hold");

test.describe("discovery identity holds", () => {
	test("a curator sees the notice and a card per hold, and the Discovery menu carries the count", async ({ page }) => {
		await signIn(page, ["Curator"]);
		await fakeApi(page, { open: [hold(holdOne, { preselectedPodcastId: podcastB }), hold(holdTwo)] });
		await openDiscovery(page);
		await expect(page.locator("#identity-holds-heading")).toHaveText("2 video(s) waiting for a podcast choice");
		await expect(cards(page)).toHaveCount(2);
		const first = page.locator(`.identity-hold[data-hold-id="${holdOne}"]`);
		await expect(first).toContainText("Shared Channel");
		await expect(first.locator("img")).toHaveAttribute("src", /hqdefault\.jpg/);
		await expect(first.locator(`button[data-podcast-id="${podcastB}"]`)).toHaveAttribute("aria-checked", "true");
		await expect(first.getByRole("button", { name: "Resolve" })).toBeEnabled();
		const second = page.locator(`.identity-hold[data-hold-id="${holdTwo}"]`);
		await expect(second.getByRole("button", { name: "Resolve" })).toBeDisabled();
		await page.locator("#avatar").click();
		await expect(page.locator(".menu-discovery").first()).toContainText("2 held");
	});

	test("Resolve posts the chosen podcast, then the holds and the Discovery list are fetched again", async ({ page }) => {
		await signIn(page, ["Curator"]);
		const sink = await fakeApi(page, { open: [hold(holdOne), hold(holdTwo)] });
		await openDiscovery(page);
		const first = page.locator(`.identity-hold[data-hold-id="${holdOne}"]`);
		await first.locator(`button[data-podcast-id="${podcastA}"]`).click();
		const discoveryBefore = sink.discoveryLists;
		const holdListsBefore = sink.holdLists;
		await first.getByRole("button", { name: "Resolve" }).click();
		await expect(cards(page)).toHaveCount(1);
		expect(sink.resolves).toEqual([{ id: holdOne, body: { podcastId: podcastA } }]);
		expect(sink.holdLists).toBeGreaterThan(holdListsBefore);
		await expect.poll(() => sink.discoveryLists).toBeGreaterThan(discoveryBefore);
	});

	test("a resolve 500 keeps the hold and says it is still open", async ({ page }) => {
		await signIn(page, ["Curator"]);
		const sink = await fakeApi(page, { open: [hold(holdOne, { preselectedPodcastId: podcastA })], resolveStatus: 500 });
		await openDiscovery(page);
		await cards(page).getByRole("button", { name: "Resolve" }).click();
		await expect(page.locator(".identity-hold__error")).toContainText("The hold is still open");
		await expect(cards(page)).toHaveCount(1);
		expect(sink.resolves).toHaveLength(1);
	});

	test("Dismiss posts and refetches the holds", async ({ page }) => {
		await signIn(page, ["Curator"]);
		const sink = await fakeApi(page, { open: [hold(holdOne)] });
		await openDiscovery(page);
		await cards(page).getByRole("button", { name: "Dismiss" }).click();
		await expect(cards(page)).toHaveCount(0);
		expect(sink.dismisses).toEqual([holdOne]);
	});

	test("a supervised curator cannot resolve but can still dismiss", async ({ page }) => {
		await signIn(page, ["SupervisedCurator"]);
		await fakeApi(page, { open: [hold(holdOne, { preselectedPodcastId: podcastA })] });
		await openDiscovery(page);
		await expect(cards(page)).toHaveCount(1);
		await expect(cards(page).getByRole("button", { name: "Resolve" })).toHaveCount(0);
		await expect(cards(page).getByRole("button", { name: "Dismiss" })).toBeEnabled();
		await expect(cards(page).getByRole("button", { name: "Set playlist scope for this podcast" })).toHaveCount(0);
	});

	test("Set playlist scope PATCHes the chosen podcast's playlist and leaves the hold open", async ({ page }) => {
		await signIn(page, ["Curator"]);
		const sink = await fakeApi(page, { open: [hold(holdOne, { preselectedPodcastId: podcastA })] });
		await openDiscovery(page);
		await cards(page).getByRole("button", { name: "Set playlist scope for this podcast" }).click();
		await cards(page).getByRole("textbox", { name: "YouTube playlist id" }).fill("PLsynthetic0001");
		await cards(page).getByRole("button", { name: "Save playlist scope" }).click();
		await expect(cards(page)).toContainText("Playlist scope saved");
		expect(sink.patches).toEqual([{ youTubePlaylistId: "PLsynthetic0001" }]);
		expect(sink.resolves).toEqual([]);
	});
});
