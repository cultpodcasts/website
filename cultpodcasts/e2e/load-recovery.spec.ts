import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";

/** The behaviour is covered by `src/app/load-recovery` specs: `ng serve` loads `@defer` code eagerly. */
test("every @error block of a @defer goes through the recovery component", () => {
	const root = join(__dirname, "..", "src", "app");
	const templates = readdirSync(root, { recursive: true, encoding: "utf8" }).filter(file => file.endsWith(".html"));
	const blocks = templates.flatMap(file =>
		[...readFileSync(join(root, file), "utf8").matchAll(/@error \{([\s\S]*?)\}/g)].map(match => ({ file, body: match[1] })));
	expect(blocks.length).toBeGreaterThanOrEqual(8);
	expect(blocks.filter(block => !block.body.includes("<app-load-error")).map(block => block.file)).toEqual([]);
});

/** Cloudflare's matching: `*` crosses `/`, and an exclude wins over an include. */
function invokesFunction(path: string): boolean {
	const routes = JSON.parse(readFileSync(join(__dirname, "..", "src", "_routes.json"), "utf8")) as { include: string[]; exclude: string[] };
	const matches = (rule: string) => new RegExp(`^${rule.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*")}$`).test(path);
	return routes.include.some(matches) && !routes.exclude.some(matches);
}

test("only the build's scripts and styles cost a Function request; other static files are served directly", () => {
	const wellKnown = readdirSync(join(__dirname, "..", "src", ".well-known")).map(file => `/.well-known/${file}`);
	expect(wellKnown).toContain("/.well-known/assetlinks.json");
	for (const path of [...wellKnown, "/assets/a.png", "/favicon.ico", "/manifest.webmanifest", "/ngsw.json", "/service-worker.js"]) {
		expect(invokesFunction(path), path).toBe(false);
	}
	for (const path of ["/chunk-A.js", "/main-A.js", "/styles-A.css"]) {
		expect(invokesFunction(path), path).toBe(true);
	}
});
