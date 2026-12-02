import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

const dockerfile = readFileSync(new URL("../../services/images.Dockerfile", import.meta.url), "utf8");
const parent = "github.com/castlemilk/shorted.com.au/services";
const children = ["asx-discovery", "market-data-sync"];

async function run(command, args, cwd, env) {
  const child = spawn(command, args, { cwd, env, stdio: ["ignore", "ignore", "pipe"] });
  let stderr = "";
  child.stderr.setEncoding("utf8").on("data", (chunk) => { stderr += chunk; });
  const [status] = await once(child, "close");
  return { status, stderr };
}

test("Docker prefetch resolves both nested modules without querying their pinned parent", async (t) => {
  if (spawnSync("go", ["version"]).error?.code === "ENOENT") {
    t.skip("Go is required for the Docker dependency-prefetch regression");
    return;
  }
  const root = mkdtempSync(join(tmpdir(), "shorted-docker-prefetch-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));

  // Only the module manifests are present during Docker prefetch.
  writeFileSync(join(root, "go.mod"), `module ${parent}\n\ngo 1.23.0\n`);
  for (const child of children) {
    mkdirSync(join(root, child));
    writeFileSync(join(root, child, "go.mod"),
      `module ${parent}/${child}\n\ngo 1.23.0\n\nrequire ${parent} v0.0.1\n`);
  }

  const requests = [];
  const proxy = createServer((req, res) => {
    requests.push(req.url);
    res.writeHead(404).end();
  });
  proxy.listen(0, "127.0.0.1");
  await once(proxy, "listening");
  t.after(() => proxy.close());

  const env = {
    ...process.env,
    GOENV: "off",
    GOFLAGS: "",
    GOWORK: "off",
    GOTOOLCHAIN: "local",
    GOMODCACHE: join(root, "cache"),
    GOPRIVATE: "",
    GONOPROXY: "none",
    GOSUMDB: "off",
    GOVCS: "*:off",
    GOPROXY: `http://127.0.0.1:${proxy.address().port}`,
  };
  for (const child of children) {
    const baseline = await run("go", ["mod", "download"], join(root, child), env);
    assert.notEqual(baseline.status, 0);
    assert.ok(requests.some((url) => url.startsWith(`/${parent}/@v/`)), baseline.stderr);
    requests.length = 0;
  }

  // Run the actual Docker shell fragment, not a second implementation.
  const loop = dockerfile.match(/^ {4}for module in asx-discovery market-data-sync; do \\\n[\s\S]*?^ {4}done && \\/m)?.[0];
  assert.ok(loop, "missing nested prefetch loop");
  const command = loop.replaceAll(/\\\n/g, "\n").replace(/ && \\$/, "");
  const result = await run("/bin/sh", ["-ec", command], root, env);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(requests, []);
});

test("Docker compile reapplies the local parent after copying tracked manifests", () => {
  const compile = dockerfile.split("\nCOPY . .\n")[1];
  assert.ok(compile, "missing source copy");
  for (const child of children) {
    const replace = compile.indexOf(`go mod edit -replace ${parent}=.. ${child}/go.mod`);
    const workspace = compile.indexOf(`go work init . ./${child}`);
    const build = compile.indexOf(`go build -o /out/${child} .)`);
    assert.ok(replace >= 0 && workspace > replace && build > workspace,
      `${child}: local replacement must be applied before the nested workspace build`);
  }
});
