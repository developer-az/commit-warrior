// Rewrites test/fixtures/cards/*.svg from the JavaScript cards. The Node and Rust
// tests both compare against these files, which is what keeps the two renderers in
// step. Run it after an intended change to a card, then run both test suites.
import { createRequire } from "node:module";
import { readFileSync, writeFileSync } from "node:fs";

const { renderCase } = createRequire(import.meta.url)("../test/fixtures/cards/render.js");
const dir = new URL("../test/fixtures/cards/", import.meta.url);
for (const item of JSON.parse(readFileSync(new URL("cases.json", dir)))) {
  writeFileSync(new URL(item.file, dir), renderCase(item));
}
