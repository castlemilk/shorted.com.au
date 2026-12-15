import fs from "node:fs";
import path from "node:path";

// Next generates a function for every opengraph-image and twitter-image route,
// and the production release (scripts/verify-vercel-function-limits.mjs) refuses
// to promote a build where one of them lacks a 15s maxDuration. That check only
// runs after the full production build, so a new image route without the export
// passes review and then blocks the release. This catches it at the source.
const appRoot = path.resolve(__dirname, "../../app");

function metadataImageFiles(directory: string): string[] {
  const found: string[] = [];
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) found.push(...metadataImageFiles(full));
    else if (/^(opengraph|twitter)-image\.(tsx?|jsx?)$/.test(entry.name)) found.push(full);
  }
  return found;
}

describe("metadata image routes", () => {
  const files = metadataImageFiles(appRoot);

  it("finds the generated image routes", () => {
    expect(files.length).toBeGreaterThan(10);
  });

  it("declare the 15s maxDuration that the release check requires", () => {
    const missing = files
      .filter((file) => !/^export const maxDuration = 15;$/m.test(fs.readFileSync(file, "utf8")))
      .map((file) => path.relative(appRoot, file));
    expect(missing).toEqual([]);
  });
});
