import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { removeEnvTemplateMappings } from "../vercel-prebuilt-file-map.mjs";

test("a prebuilt upload omits only the two documentation mappings across function aliases", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "shorted-file-map-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const dir = join(root, "functions", "pages", "stock.func");
  await mkdir(dir, { recursive: true });
  await symlink("stock.func", join(dir, "..", "stock.rsc.func"), "dir");
  const file = join(dir, ".vc-config.json");
  const runtime = { "web/public/openapi.json": "web/public/openapi.json", "alias": "actual/file" };
  const config = { runtime: "nodejs", filePathMap: {
    ...runtime, "web/.env.example": "web/.env.example", "web/.env.local.example": "web/.env.local.example",
  }};
  await writeFile(file, JSON.stringify(config));
  assert.equal(await removeEnvTemplateMappings(root), 2);
  assert.equal(await removeEnvTemplateMappings(root), 0);
  assert.deepEqual(JSON.parse(await readFile(file)), { ...config, filePathMap: runtime });
});
