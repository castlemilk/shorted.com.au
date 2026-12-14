import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

/**
 * The stores return internal records (account id, stored display name, handle,
 * avatar, trust score). A new reader that forgets the public projection would
 * publish them, so every module outside the community library that can reach a
 * record reader or writer must also use the projection, and no client
 * component may name the internal types at all.
 */
const SRC = path.resolve(__dirname, "../../../..");
const LIB = path.resolve(__dirname, "..");
const COMPONENTS = path.join(SRC, "@/components");

const RECORD_ACCESS =
  /\b(?:getCachedCommunity(?:Threads|Thread|Comments|PulseItems|PulseReplies)|listCommunity(?:Threads|PulseItems|Comments|PulseReplies)|getCommunityThread|createCommunity(?:Thread|Comment|PulseItem|PulseReply)|getCommunityStore|firestoreCommunityStore|postgresCommunityStore)\b/;
const PROJECTION =
  /\btoPublicCommunity(?:Thread|Comment|PulseItem)\b/;
const INTERNAL_TYPE =
  /\b(?:CommunityAuthorSnapshot|CommunityThread|CommunityComment|CommunityPulseItem)\b/;

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      return ["__tests__", "node_modules", "gen"].includes(entry.name)
        ? []
        : sourceFiles(full);
    }
    return /\.(?:ts|tsx|mts)$/.test(entry.name) &&
      !/\.(?:test|spec|stories)\./.test(entry.name)
      ? [full]
      : [];
  });
}

describe("community public boundary (source guard)", () => {
  const outsideLibrary = sourceFiles(SRC).filter(
    (file) => !file.startsWith(LIB + path.sep),
  );

  it("finds the readers it is meant to guard", () => {
    const readers = outsideLibrary.filter((file) =>
      RECORD_ACCESS.test(readFileSync(file, "utf8")),
    );
    // Five record routes and the thread page today; the guard must not pass
    // because a rename left it matching nothing.
    expect(readers.length).toBeGreaterThanOrEqual(6);
  });

  it("projects a public DTO wherever a community record is read or created", () => {
    const unprojected = outsideLibrary.filter((file) => {
      const source = readFileSync(file, "utf8");
      return RECORD_ACCESS.test(source) && !PROJECTION.test(source);
    });
    expect(unprojected.map((file) => path.relative(SRC, file))).toEqual([]);
  });

  it("keeps the internal record types out of every component", () => {
    const offenders = sourceFiles(COMPONENTS).filter((file) =>
      INTERNAL_TYPE.test(readFileSync(file, "utf8")),
    );
    expect(offenders.map((file) => path.relative(SRC, file))).toEqual([]);
  });

  it("never falls back to an account email for a name", () => {
    const offenders = sourceFiles(SRC).filter((file) => {
      if (!/[\\/]community[\\/]/.test(file)) return false;
      return /\buser\??\.email\b/.test(readFileSync(file, "utf8"));
    });
    expect(offenders.map((file) => path.relative(SRC, file))).toEqual([]);
  });
});
