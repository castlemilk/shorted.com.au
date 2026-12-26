// A test that no check runs goes stale without a word: forty of them had, and one was wrong.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join, matchesGlob } from "node:path";
import test from "node:test";
import { parse } from "yaml";

const root = join(import.meta.dirname, "../..");

// Left out on purpose, with why. Each still runs by hand.
const BY_HAND = {
  "scripts/tests/mcp-app.test.mjs": "needs web's packages and a browser",
  "scripts/tests/mcp-cards.test.mjs": "needs web's packages",
  "web/scripts/crawl-trader-accounts.test.mjs": "needs web's packages",
  "web/scripts/geo/geo-index.test.mjs": "needs web's packages",
  "web/scripts/geo/lga-adjacency.test.mjs": "needs web's packages",
  "web/scripts/geo/lga-cross-border.test.mjs": "needs web's packages",
};

// Every file or pattern a workflow step hands to `node --test`, from the repository root.
function claims() {
  const found = [];
  const scripts = JSON.parse(readFileSync(join(root, "web/package.json"), "utf8")).scripts;
  const dir = join(root, ".github/workflows");
  for (const file of readdirSync(dir).filter((f) => /\.ya?ml$/.test(f))) {
    for (const job of Object.values(parse(readFileSync(join(dir, file), "utf8")).jobs ?? {})) {
      for (const step of job.steps ?? []) {
        const cwd = step["working-directory"] ?? job.defaults?.run?.["working-directory"] ?? ".";
        const run = String(step.run ?? "").replace(/npm run ([\w:-]+)/g, (all, name) => scripts[name] ?? all);
        for (const [, args] of run.matchAll(/node --test ([^\n&|;]*)/g)) {
          for (const word of args.trim().split(/\s+/)) if (/\.test\.mjs$/.test(word)) found.push(join(cwd, word));
        }
      }
    }
  }
  return found;
}

test("a check runs every node test file, or the list says why not", () => {
  const files = execFileSync("git", ["ls-files", "*.test.mjs"], { cwd: root, encoding: "utf8" }).trim().split("\n");
  const patterns = claims();
  const missed = files.filter((file) => !(file in BY_HAND) && !patterns.some((p) => matchesGlob(file, p)));
  assert.deepEqual(missed, [], 'add these to "Contracts that no other check runs" in repo-hygiene.yml');
  for (const file of Object.keys(BY_HAND)) assert.ok(files.includes(file), `${file} is gone, so take it off the list`);
});
