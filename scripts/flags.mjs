#!/usr/bin/env node
// The feature flags of this repository, from web/src/@/lib/flags/registry.ts.
//
//   node scripts/flags.mjs          every flag: what it does, where it is read, what is due
//   node scripts/flags.mjs check    fails when the registry and the code disagree
//   node scripts/flags.mjs sync     writes the shared flag code into the Cloudflare Workers
//
// It reads files. It never asks Flaggr, so it cannot say whether a flag is on.
// How to add, target and retire a flag: docs/feature-flags.md.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { FLAGS } from "../web/src/@/lib/flags/registry.ts";

export const ROOT = fileURLToPath(new URL("../", import.meta.url));
const REGISTRY = "web/src/@/lib/flags/registry.ts";

// Every file that asks Flaggr itself. A new one means the rules are written out once more:
// use the shared reader for that surface instead (docs/feature-flags.md).
export const READERS = [
  "scripts/take-writer/src/flaggr.ts",
  "services/chat-service/model_flag.go",
  "services/edge-worker/image-cache.js",
  "services/edge-worker/prewarm.js",
  "services/edge-worker/public-documents.js",
  "services/edge-worker/shared/deephost-choice.js",
  "services/edge-worker/web-origin-router.js",
  "services/edge-worker/worker.js",
  "web/src/@/lib/flags/snapshot.ts",
];
const ASKS_FLAGGR = "/api/sdk/v1/flags|/api/flags/evaluate|flaggr-dev/flaggr-go\"";
const CODE = ["*.ts", "*.tsx", "*.js", "*.mjs", "*.go", "*.tf"];
// web/scripts/local stands in for Flaggr on a local copy of the site. It answers the question, it never asks it.
const NOT_CODE = [":!web/scripts/local/**", ":!*.test.*", ":!*_test.go", ":!**/__tests__/**", ":!scripts/flags.mjs", `:!${REGISTRY}`];

function filesWith(pattern, ...how) {
  try {
    return execFileSync("git", ["grep", "-l", "--untracked", ...how, "-e", pattern, "--", ...CODE, ...NOT_CODE], {
      cwd: ROOT,
      encoding: "utf8",
    }).trim().split("\n");
  } catch (error) {
    if (error.status === 1) return []; // git grep found nothing
    throw error;
  }
}

/** Where a flag's key is written in the code, tests aside. */
export const filesNaming = (key) => filesWith(`["'\`]${key}["'\`]`, "-E");

/** The flag keys a reader names: `chat-model` in `const chatModelFlagKey = "chat-model"`. */
export function keysNamedIn(source) {
  return [...source.matchAll(/\w*(?:FLAG|Flag|flag)\w*\s*(?::|:?=)[^"\n;]*"([a-z0-9]+(?:-[a-z0-9]+)+)"/g)].map((m) => m[1]);
}

// Terraform uploads each Worker as one file, so what they share is written into each of them.
const RULES = "web/src/@/lib/flags/evaluate.ts";
const DEEPHOST = "services/edge-worker/shared/deephost-choice.js";
export const WORKERS = {
  "services/edge-worker/worker.js": [RULES],
  "services/edge-worker/web-origin-router.js": [RULES, DEEPHOST],
  "services/edge-worker/public-documents.js": [RULES, DEEPHOST],
  "services/edge-worker/image-cache.js": [RULES, DEEPHOST],
};
const BLOCK = /\n\/\/ >>> shared flag code[^\n]*\n[\s\S]*\/\/ <<< shared flag code\n/;

/** A shared file as a Worker carries it: no types, no exports, nothing before its first `const`. */
function shareable(path) {
  const source = readFileSync(join(ROOT, path), "utf8");
  const plain = path.endsWith(".ts") ? untyped(source) : source;
  return plain.slice(plain.indexOf("\nconst ") + 1).replace(/^export /gm, "").trimEnd();
}

/** Node replaces types with spaces. Close the gaps it left, on the lines it changed. */
function untyped(source) {
  const before = source.split("\n");
  return stripTypeScriptTypes(source)
    .split("\n")
    .map((line, i) =>
      line === before[i] ? line : line.replace(/(\S) {2,}(?=\S)/g, "$1 ").replace(/ +([,)])/g, "$1").trimEnd(),
    )
    .join("\n");
}

/** A Worker's source with the shared code it should carry. */
export function withSharedCode(worker, source) {
  const parts = WORKERS[worker].map((path) => `// From ${path}\n${shareable(path)}`);
  const block = `
// >>> shared flag code: written by \`node scripts/flags.mjs sync\`. Do not edit it here.
${parts.join("\n\n")}
// <<< shared flag code
`;
  return BLOCK.test(source) ? source.replace(BLOCK, () => block) : source.trimEnd() + "\n" + block;
}

export function problems(flags = FLAGS) {
  const found = [];
  for (const worker of Object.keys(WORKERS)) {
    const source = readFileSync(join(ROOT, worker), "utf8");
    if (source !== withSharedCode(worker, source)) {
      found.push(`${worker} carries old shared flag code. Run: node scripts/flags.mjs sync`);
    }
  }
  const readers = filesWith(ASKS_FLAGGR, "-E");
  for (const file of readers.filter((one) => !READERS.includes(one))) {
    found.push(`${file} asks Flaggr by itself. Use the shared reader, or add it to READERS in scripts/flags.mjs and say why.`);
  }
  for (const file of READERS.filter((one) => !readers.includes(one))) {
    found.push(`${file} no longer asks Flaggr. Take it out of READERS in scripts/flags.mjs.`);
  }
  for (const file of readers) {
    for (const key of new Set(keysNamedIn(readFileSync(join(ROOT, file), "utf8")))) {
      if (!(key in flags)) found.push(`${file} reads ${key}, which is not in ${REGISTRY}.`);
    }
  }
  for (const key of Object.keys(flags)) {
    if (filesNaming(key).length === 0) found.push(`Nothing reads ${key} any more. Take it out of ${REGISTRY}, then delete it in Flaggr.`);
  }
  return found;
}

function list(today = new Date().toISOString().slice(0, 10)) {
  for (const [key, flag] of Object.entries(FLAGS)) {
    const due = flag.reviewBy && flag.reviewBy <= today ? "  <- due" : "";
    console.log(`${key}  (${flag.kind}, ${flag.surfaces.join(", ")})`);
    console.log(`  ${flag.purpose}`);
    console.log(`  Added ${flag.added}. Without Flaggr: ${flag.fallback === false ? "off" : flag.fallback}.`);
    if (flag.kind === "release") {
      console.log(`  Look at it again by ${flag.reviewBy}.${due}`);
      console.log(`  To retire: ${flag.retire}`);
    }
    for (const file of filesNaming(key)) console.log(`    ${file}`);
    console.log();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [command = "list"] = process.argv.slice(2);
  if (command === "list") list();
  else if (command === "check") {
    const found = problems();
    for (const line of found) console.error(line);
    process.exitCode = found.length ? 1 : 0;
    if (!found.length) console.log(`${Object.keys(FLAGS).length} flags, all accounted for.`);
  } else if (command === "sync") {
    for (const worker of Object.keys(WORKERS)) {
      const path = join(ROOT, worker);
      const source = readFileSync(path, "utf8");
      const next = withSharedCode(worker, source);
      if (next !== source) writeFileSync(path, next);
      console.log(`${next === source ? "same   " : "written"} ${worker}`);
    }
  } else {
    console.error("Usage: node scripts/flags.mjs [list | check | sync]");
    process.exitCode = 2;
  }
}
