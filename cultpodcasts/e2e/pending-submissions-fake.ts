import { expect, Locator, Page, Route } from "@playwright/test";
import { catalogueE2eOrigin as appOrigin } from "./catalogue-origin";
import { azureSubmitStaged, stagedIds, submitUrlUrls } from "../src/app/submit-url-contract";

/** Shared faked API and helpers of the pending-submissions specs (website #757). Synthetic data only. */
export const firstId = stagedIds.stagedId;
export const secondId = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
export const thirdId = "ffffffff-ffff-4fff-8fff-ffffffffffff";
export const youTubeUrl = submitUrlUrls.youTubeUnknownOwner;

export type Staged = Record<string, unknown>;

export function stagedItem(over: Staged = {}): Staged {
	return {
		id: firstId,
		state: "Staged",
		source: "Website",
		submittedUrl: youTubeUrl,
		normalisedUrls: [youTubeUrl],
		etag: "\"etag-1\"",
		service: "youtube",
		createdAt: "2026-12-16T10:00:00Z",
		updatedAt: "2026-12-16T10:00:00Z",
		expiresAt: "2026-12-30T10:00:00Z",
		guess: { kind: "NewsReport", confidence: "Medium", reasons: ["The channel publishes news"] },
		scraped: { title: "Synthetic report", description: "A synthetic description.", showName: "Stage Channel", services: {} },
		owner: { title: "Stage Channel", youTubeChannelId: "UCstagechannel0001" },
		returns: [],
		...over
	};
}

export const json = (route: Route, body: unknown, status = 200, headers: Record<string, string> = {}) =>
	route.fulfill({ status, contentType: "application/json", headers, body: JSON.stringify(body) });

export type Sink = {
	lists: number;
	listUrls: string[];
	gets: string[];
	commits: { id: string; body: Record<string, unknown>; ifMatch?: string }[];
	discards: { id: string; body: Record<string, unknown> }[];
	approvals: { id: string; ifMatch?: string }[];
	returns: { id: string; body: Record<string, unknown>; ifMatch?: string }[];
	bulk: number;
	writes: string[];
};

export type Fake = {
	/** What GET /staged-submissions answers, per call (the last one repeats). Default: no items. */
	lists?: Staged[][];
	listStatus?: number;
	items?: Record<string, Staged>;
	bulkBody?: unknown;
	submit?: { status: number; body: unknown };
};

export async function signIn(page: Page, roles: string[]) {
	await page.addInitScript((signedRoles) => {
		(globalThis as { __E2E_CURATOR__?: boolean }).__E2E_CURATOR__ = true;
		(globalThis as { __E2E_ROLES__?: string[] }).__E2E_ROLES__ = signedRoles;
	}, roles);
}

export async function fakeApi(page: Page, fake: Fake): Promise<Sink> {
	const sink: Sink = { lists: 0, listUrls: [], gets: [], commits: [], discards: [], approvals: [], returns: [], bulk: 0, writes: [] };
	const lists = fake.lists ?? [[]];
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
		if (method === "GET" && path === "/staged-submissions") {
			sink.listUrls.push(url.search);
			const body = lists[Math.min(sink.lists, lists.length - 1)];
			sink.lists++;
			if (fake.listStatus && fake.listStatus !== 200) {
				await json(route, {}, fake.listStatus);
				return;
			}
			await json(route, body);
			return;
		}
		if (method === "POST" && path === "/staged-submissions/commit-high-confidence") {
			sink.bulk++;
			await json(route, fake.bulkBody ?? []);
			return;
		}
		const staged = /^\/staged-submissions\/([^/]+)(?:\/(commit|discard|approve|return))?$/.exec(path);
		if (staged) {
			const [, id, action] = staged;
			if (method === "GET" && !action) {
				sink.gets.push(id);
				const found = fake.items?.[id];
				if (found) {
					await json(route, found);
				} else {
					await json(route, {}, 404);
				}
				return;
			}
			if (method === "POST" && action === "commit") {
				sink.commits.push({ id, body: request.postDataJSON(), ifMatch: request.headers()["if-match"] });
				await json(route, { outcome: "Committed", kind: (request.postDataJSON() as { kind: string }).kind, parentCreated: true }, 202);
				return;
			}
			if (method === "POST" && action === "discard") {
				sink.discards.push({ id, body: request.postDataJSON() });
				await route.fulfill({ status: 202, body: "" });
				return;
			}
			if (method === "POST" && action === "approve") {
				sink.approvals.push({ id, ifMatch: request.headers()["if-match"] });
				await json(route, { outcome: "Committed", kind: "Episode", parentCreated: false }, 202);
				return;
			}
			if (method === "POST" && action === "return") {
				sink.returns.push({ id, body: request.postDataJSON(), ifMatch: request.headers()["if-match"] });
				await json(route, { outcome: "Returned", parentCreated: false }, 202);
				return;
			}
		}
		if (method === "GET" && path === "/submit/lookup") {
			await json(route, { known: false, kind: "podcast-service" });
			return;
		}
		if (method === "POST" && path === "/submit") {
			const answer = fake.submit ?? { status: 200, body: azureSubmitStaged(firstId, "Episode", "High") };
			await json(route, answer.body, answer.status, { "X-Origin": "true" });
			return;
		}
		await json(route, {});
	});
	return sink;
}

export function rows(page: Page): Locator {
	return page.locator(".pending-row");
}

export function rowFor(page: Page, id: string): Locator {
	return page.locator(`.pending-row[data-staged-id="${id}"]`);
}

export async function openPending(page: Page) {
	await page.goto("/pending");
	await expect(page.locator("app-pending-submissions")).toBeVisible();
}


/** Lets the app through and answers everything else with an empty object; call from test.beforeEach. */
export async function blockUnfakedApi(page: Page) {
	await page.route("**/*", async (route) => {
		if (route.request().url().startsWith(appOrigin)) {
			await route.continue();
			return;
		}
		await json(route, {});
	});
}
