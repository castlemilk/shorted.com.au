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

// The schema's locked Buf dependencies are public. Do not use a registry
// token or invoke any of the remote SDK generators in this documentation job.
const env = { ...process.env };
delete env.BUF_TOKEN;
execFileSync("buf", [
  "generate",
  "--timeout", "15m",
  "--template", JSON.stringify({ ...template, plugins }),
], {
  cwd: fileURLToPath(protoDir),
  env,
  stdio: "inherit",
});
