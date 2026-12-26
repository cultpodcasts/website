import { expect, Page, test } from "@playwright/test";
import { catalogueE2eOrigin as appOrigin } from "./catalogue-origin";

/** website#879: a search containing "/" did nothing (NG04002). Typed or opened directly, the text is sent as it is. */
const TEXT = "LEV TAHOR #ALAS7AM (23/12/26)? \u{1F6A8}";

async function fakeApi(page: Page): Promise<string[]> {
	const searches: string[] = [];
	await page.route("**/*", async (route) => {
		const request = route.request();
		if (request.url().startsWith(appOrigin)) {
			await route.continue();
			return;
		}
		if (new URL(request.url()).pathname === "/search" && request.method() === "POST") {
			const body = request.postDataJSON() as { search: string };
			searches.push(body.search);
			await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ value: [] }) });
			return;
		}
		await route.fulfill({ status: 200, contentType: "application/json", body: "{}" });
	});
	return searches;
}

test.describe("search text with a slash", () => {
	test("typed into the search box, then reloaded, searches for the text as typed", async ({ page }) => {
		const searches = await fakeApi(page);
		await page.goto("/");
		const box = page.locator("app-search-bar textarea, app-search-bar input").filter({ visible: true }).first();
		await box.fill(TEXT);
		await box.press("Enter");
		await expect(page).toHaveURL(/\/search\/.*23%2F12%2F26/);
		await expect.poll(() => searches).toContain(TEXT);

		searches.length = 0;
		await page.reload();
		await expect.poll(() => searches).toContain(TEXT);
		await expect(box).toHaveValue(TEXT);
	});
});
