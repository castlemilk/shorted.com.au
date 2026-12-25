import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { FLAGS } from "../../web/src/@/lib/flags/registry.ts";
import { ROOT, keysNamedIn, problems } from "../flags.mjs";

test("the registry and the code agree", () => {
  assert.deepEqual(problems(), []);
});

test("a flag nothing reads, and a flag nobody registered, are both found", () => {
  const { "chat-model": _, ...missingOne } = FLAGS;
  const found = problems({ ...missingOne, "gone-from-the-code": {} }).join("\n");
  assert.match(found, /model_flag\.go reads chat-model, which is not in/);
  assert.match(found, /Nothing reads gone-from-the-code any more/);
});

test("the keys a reader names are found however it names them", () => {
  assert.deepEqual(keysNamedIn('const chatModelFlagKey = "chat-model"'), ["chat-model"]);
  assert.deepEqual(keysNamedIn('const flagKey = (env.X_KEY || "a-b-c").trim();'), ["a-b-c"]);
  assert.deepEqual(keysNamedIn('export const DEFAULT_FLAG_KEY = "a-b";'), ["a-b"]);
  assert.deepEqual(keysNamedIn('headers.get("content-type"); const enabled = "x-y";'), []);
});

test("a change being released on the site stays off without Flaggr", () => {
  for (const [key, flag] of Object.entries(FLAGS)) {
    if (flag.surfaces.includes("web") && flag.kind === "release") assert.equal(flag.fallback, false, key);
  }
});

test("dates are days that exist, and a release flag says how it goes", () => {
  for (const [key, flag] of Object.entries(FLAGS)) {
    for (const day of [flag.added, flag.reviewBy].filter(Boolean)) {
      assert.equal(new Date(`${day}T00:00:00Z`).toISOString().slice(0, 10), day, key);
    }
    if (flag.kind === "release") assert.ok(flag.reviewBy > flag.added && flag.retire, key);
    const doc = /docs\/[\w./-]+\.md/.exec(flag.retire ?? "")?.[0];
    if (doc) assert.ok(existsSync(join(ROOT, doc)), `${key} points at ${doc}`);
  }
});
