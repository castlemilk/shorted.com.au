import { readFile, rename, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { builtFunctions } from "./verify-vercel-function-limits.mjs";

const templates = ["web/.env.example", "web/.env.local.example"];

// Vercel's Next adapter can map documentation into a function even though
// .vercelignore correctly keeps dotenv files out of the uploaded archive.
export async function removeEnvTemplateMappings(outputDirectory) {
  const functions = join(outputDirectory, "functions");
  let removed = 0;
  for await (const route of builtFunctions(functions)) {
    const file = join(functions, route + ".func", ".vc-config.json");
    const config = JSON.parse(await readFile(file, "utf8"));
    const mappings = config.filePathMap;
    const obsolete = templates.filter(path => mappings?.[path] === path);
    if (!obsolete.length) continue;
    for (const path of obsolete) delete mappings[path];
    const temporary = file + "." + process.pid + ".tmp";
    await writeFile(temporary, JSON.stringify(config) + "\n");
    await rename(temporary, file);
    removed += obsolete.length;
  }
  return removed;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const removed = await removeEnvTemplateMappings(resolve(process.argv[2] ?? ".vercel/output"));
  console.log(`Removed ${removed} example dotenv mappings from the prebuilt functions.`);
}
