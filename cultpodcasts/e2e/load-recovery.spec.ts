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
