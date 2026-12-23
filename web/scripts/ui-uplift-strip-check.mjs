#!/usr/bin/env node
// The UI uplift's classic-identity check (docs/feature/ui-uplift/design.md).
//
// While the uplift sits behind the web-ui-uplift flag, a shared file may only
// GAIN class tokens that start with `uplift:`, `uplift-dark:` or a zero-specificity
// `[:where([data-ui=uplift]_…)]:` variant (they match only
// under <html data-ui="uplift">). This script deletes those tokens from the
// current version of each file and compares what is left with the base
// version: equal means today's site cannot have changed through that file.
//
// Usage (from web/ or anywhere in the repo):
//   node web/scripts/ui-uplift-strip-check.mjs                 # every changed file
//   node web/scripts/ui-uplift-strip-check.mjs src/a.tsx ...   # just these (paths relative to web/)
//   node web/scripts/ui-uplift-strip-check.mjs --base <tree-ish> ...
//
// Default base: origin/main. Default files: every .ts/.tsx/.mjs/.css under
// web/src that differs from the base (working tree, committed or not, plus
// untracked files), less tests, stories and the uplift-only places
// (src/app/uplift/**, src/styles/uplift/**), which never render classic.
//
// Output, one line per file:
//   ok      the file differs from the base only by uplift tokens
//   DIFF    something else changed: a short diff follows. Either undo it or
//           express it another way (docs/feature/ui-uplift/design.md, "Six ways")
//           and list the file, with the reason, in the pull request.
//   NEW     a file the base does not have: not checkable by stripping. Fine for
//           an uplift-only module; a reviewer confirms nothing classic mounts it.
//   GONE    a file the current tree deleted (dead code: the type check, not
//           this script, proves nothing still imports it).
// Exit 1 when any file is DIFF.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const WEB = join(dirname(fileURLToPath(import.meta.url)), "..");
process.chdir(WEB);

const args = process.argv.slice(2);
let base = "origin/main";
const files = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] === "--base") base = args[++i];
  else if (args[i] === "--help" || args[i] === "-h") {
    console.log("node scripts/ui-uplift-strip-check.mjs [--base <tree-ish>] [files relative to web/...]");
    process.exit(0);
  } else files.push(args[i]);
}

const git = (...a) =>
  execFileSync("git", a, { encoding: "utf8", maxBuffer: 64 << 20, stdio: ["ignore", "pipe", "ignore"] });
const prefix = git("rev-parse", "--show-prefix").trim(); // "web/"

function changedFiles() {
  const tracked = git("diff", "--name-only", base, "--", "src").split("\n").filter(Boolean);
  const untracked = git("ls-files", "--others", "--exclude-standard", "--", "src")
    .split("\n")
    .filter(Boolean)
    .map((p) => prefix + p);
  return [...new Set([...tracked, ...untracked])]
    .map((p) => (p.startsWith(prefix) ? p.slice(prefix.length) : p))
    .filter((p) => /\.(tsx?|mjs|css)$/.test(p))
    .filter((p) => !/(__tests__|\.test\.|\.stories\.|^src\/app\/uplift\/|^src\/styles\/uplift\/)/.test(p))
    .sort();
}

// `uplift:` / `uplift-dark:`, and a zero-specificity uplift variant such as
// `[:where([data-ui=uplift]_&)]:gap-…` (it needs an ancestor carrying the
// attribute; no comma, so it cannot hide a selector list that matches here).
const UPLIFT_TOKEN = /(^|[\s"'`])(?:uplift|uplift-dark|\[:where\(\[data-ui=uplift\]_[^\s"'`,]*?\)\]):[^\s"'`]+/g;

function strip(text) {
  let out = text;
  // Remove the tokens, keeping the delimiter before each.
  for (let i = 0; i < 3; i++) out = out.replace(UPLIFT_TOKEN, "$1");
  // String literals the removal left empty, and the comma that separated them
  // (cn("a", "uplift:x") -> cn("a", "")).
  out = out.replace(/,\s*(["'`])\s*\1/g, "").replace(/(["'`])\s*\1\s*,/g, "");
  // Whitespace inside class strings is not significant.
  return out
    .replace(/[ \t]+/g, " ")
    .replace(/ +(["'`])/g, "$1")
    .replace(/(["'`]) +/g, "$1")
    .split("\n")
    .map((l) => l.trimEnd())
    .filter((l) => l.trim() !== "")
    .join("\n");
}

function baseText(p) {
  try {
    return git("show", `${base}:${prefix}${p}`);
  } catch {
    return null;
  }
}

const list = files.length ? files : changedFiles();
let bad = 0;
let fresh = 0;
let gone = 0;
for (const p of list) {
  const before = baseText(p);
  const after = existsSync(p) ? readFileSync(p, "utf8") : null;
  if (before === null && after !== null) {
    console.log(`NEW    ${p}`);
    fresh++;
    continue;
  }
  if (after === null) {
    console.log(`GONE   ${p}`);
    gone++;
    continue;
  }
  const a = strip(before);
  const b = strip(after);
  if (a === b) {
    console.log(`ok     ${p}`);
    continue;
  }
  bad++;
  const al = a.split("\n");
  const bl = b.split("\n");
  let i = 0;
  while (i < al.length && i < bl.length && al[i] === bl[i]) i++;
  let j = 0;
  while (j < al.length - i && j < bl.length - i && al[al.length - 1 - j] === bl[bl.length - 1 - j]) j++;
  console.log(`DIFF   ${p}: beyond uplift tokens near stripped line ${i + 1}`);
  for (const l of al.slice(i, al.length - j).slice(0, 6)) console.log(`   - ${l.slice(0, 200)}`);
  for (const l of bl.slice(i, bl.length - j).slice(0, 6)) console.log(`   + ${l.slice(0, 200)}`);
}
console.log(`\n${list.length} files checked against ${base}: ${bad} need review, ${fresh} new, ${gone} deleted`);
process.exit(bad ? 1 : 0);
