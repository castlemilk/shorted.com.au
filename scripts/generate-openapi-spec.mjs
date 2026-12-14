import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";

const protoDir = new URL("../proto/", import.meta.url);
const template = parse(readFileSync(new URL("buf.gen.yaml", protoDir), "utf8"));
const plugins = template.plugins.filter(({ plugin }) => plugin === "connect-openapi");
if (plugins.length !== 1) {
  throw new Error("Expected one local connect-openapi plugin in proto/buf.gen.yaml");
}

// The docs use public schema dependencies and one local plugin. The CI step
// handles registry authentication before running the generator.
execFileSync("buf", [
  "generate",
  "--timeout", "15m",
  "--template", JSON.stringify({ ...template, plugins }),
], {
  cwd: fileURLToPath(protoDir),
  stdio: "inherit",
});
