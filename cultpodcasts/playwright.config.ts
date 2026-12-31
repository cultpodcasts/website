import { defineConfig, devices } from "@playwright/test";

/**
 * Behavior-first e2e harness. Prefer route mocks over live Auth0.
 * Set PLAYWRIGHT_BASE_URL to exercise a running app (8788 or 4200).
 * Default fixtures run without a live Angular server.
 *
 * Hero layout geometry (`e2e/hero-layout.spec.ts`) compiles real billboard Sass
 * into setContent documents — no Angular server required.
 * Chrome search overlay (`e2e/chrome-search-layout.spec.ts`) compiles
 * app.component.sass and hit-tests the field while scrolling.
 */
export default defineConfig({
	testDir: "./e2e",
	testIgnore: ["catalogue-pages.spec.ts", "browse-filter-fragment.spec.ts", "homepage-hero-desc.spec.ts", "homepage-hero-expand.spec.ts", "home-chrome-dock.spec.ts", "catalogue-playable-edit.spec.ts", "search-suggestion-kinds.spec.ts", "film-trailers-rail.spec.ts", "abc-iview-icon.spec.ts", "cbc-gem-icon.spec.ts", "homepage-hero-first-paint.spec.ts", "film-shows-facet.spec.ts", "episode-art-band.spec.ts", "edit-dialog-forms.spec.ts", "item-hero-description.spec.ts", "hero-desc-real-payloads.spec.ts", "staged-add-dialog.spec.ts", "pending-submissions.spec.ts", "pending-submissions.tour.spec.ts", "discovery-identity-holds.spec.ts", "elimination-terms.spec.ts", "x-post-order.spec.ts", "discovery-subject-suggestions.spec.ts", "podcast-merge-preview.spec.ts", "search-slash.spec.ts", "discovery-film-panel.spec.ts", "load-recovery.spec.ts", "discovery-submission-review.spec.ts"],
	fullyParallel: true,
	forbidOnly: !!process.env.CI,
	retries: process.env.CI ? 1 : 0,
	reporter: "list",
	use: {
		baseURL: process.env.PLAYWRIGHT_BASE_URL ?? "http://127.0.0.1:4173",
		trace: "on-first-retry",
		...devices["Desktop Chrome"]
	},
	projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }]
});
