import { evaluateFlag, type FlagAnswer, type FlagVisitor } from "./evaluate";
import { FLAGS, type FlagDefinition } from "./registry";
import { flaggrIsConfigured, flagSnapshot } from "./snapshot";

export interface FlagStatus {
  key: string;
  flag: FlagDefinition;
  /** What the rules answer for the visitor, or null for a flag its own service asks about. */
  answer: FlagAnswer | null;
}

/** Whether this server can ask Flaggr, and got an answer it trusts. */
export type FlaggrState = "answered" | "no answer" | "not set up";

export interface FlagReport {
  flaggr: FlaggrState;
  flags: FlagStatus[];
}

/** The release asks this of a new version before visitors get it (scripts/vercel-release.mjs). */
export async function flaggrState(): Promise<FlaggrState> {
  return stateOf(await flagSnapshot());
}

function stateOf(snapshot: Awaited<ReturnType<typeof flagSnapshot>>): FlaggrState {
  if (!flaggrIsConfigured()) return "not set up";
  return snapshot ? "answered" : "no answer";
}

/** Every registered flag, with the answer and the reason for one visitor. For the admin view. */
export async function flagReport(visitor: FlagVisitor): Promise<FlagReport> {
  const snapshot = await flagSnapshot();
  const flags = Object.entries(FLAGS as Record<string, FlagDefinition>).map(([key, flag]) => {
    // The edge answers by the same rules. The chat service and the newsroom send Flaggr their own.
    const ours = flag.surfaces.includes("web") || flag.surfaces.includes("edge");
    const answer = ours && snapshot ? evaluateFlag(snapshot.get(key), visitor) : null;
    return { key, flag, answer };
  });
  return { flaggr: stateOf(snapshot), flags };
}
