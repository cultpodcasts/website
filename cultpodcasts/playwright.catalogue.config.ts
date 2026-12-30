import { defineConfig, devices } from "@playwright/test";
import { catalogueE2eOrigin as origin, catalogueE2ePort as port } from "./e2e/catalogue-origin";

/**
 * Real routes, faked search. No Auth0, Cosmos, or public API.
 * Kept off the default e2e config so the setContent suite does not wait on ng serve.
 */
export default defineConfig({
	testDir: "./e2e",
	testMatch: ["catalogue-pages.spec.ts", "browse-filter-fragment.spec.ts", "homepage-hero-desc.spec.ts", "homepage-hero-expand.spec.ts", "home-chrome-dock.spec.ts", "catalogue-playable-edit.spec.ts", "search-suggestion-kinds.spec.ts", "film-trailers-rail.spec.ts", "abc-iview-icon.spec.ts", "cbc-gem-icon.spec.ts", "homepage-hero-first-paint.spec.ts", "film-shows-facet.spec.ts", "episode-art-band.spec.ts", "edit-dialog-forms.spec.ts", "item-hero-description.spec.ts", "hero-desc-real-payloads.spec.ts", "staged-add-dialog.spec.ts", "pending-submissions.spec.ts", "pending-submissions.tour.spec.ts", "discovery-identity-holds.spec.ts", "elimination-terms.spec.ts", "x-post-order.spec.ts", "discovery-subject-suggestions.spec.ts", "podcast-merge-preview.spec.ts", "search-slash.spec.ts", "discovery-film-panel.spec.ts", "load-recovery.spec.ts", "discovery-submission-review.spec.ts"],
	fullyParallel: false,
	// One shared ng serve: parallel files starve chrome-dock's rAF walk and delay fragment tidy.
	workers: 1,
	// Pre-push runs this after unit + main e2e; one retry covers load/hydration flakes.
	retries: 1,
	reporter: "list",
	// Hero desc holds 9s for rotation; chrome-dock walks fractional scroll positions × 6 rAFs.
	timeout: 60_000,
	use: {
		baseURL: origin,
		trace: "on-first-retry",
		...devices["Desktop Chrome"]
	},
	webServer: {
		command: `npx ng serve --host 127.0.0.1 --port ${port} --ssl=false`,
		url: origin,
		reuseExistingServer: true,
		// Cold ng serve (SSR browser+server bundles) measured ~412s on a loaded machine; 180s was the readiness fail.
		timeout: 600_000
	}
});
