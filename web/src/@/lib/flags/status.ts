import { evaluateFlag, type FlagAnswer, type FlagVisitor } from "./evaluate";
import { fallbackOf, FLAGS, type FlagDefinition } from "./registry";
import { flaggrIsConfigured, flagSnapshot } from "./snapshot";

export interface FlagStatus {
  key: string;
  flag: FlagDefinition;
  /** What the rules answer for the visitor, or null for a flag its own service asks about. */
  answer: FlagAnswer | null;
}

export interface FlagReport {
  /** Whether this server can ask Flaggr, and got an answer it trusts. */
  flaggr: "answered" | "no answer" | "not set up";
  flags: FlagStatus[];
}

/** Every registered flag, with the answer and the reason for one visitor. For the admin view. */
export async function flagReport(visitor: FlagVisitor): Promise<FlagReport> {
  const snapshot = await flagSnapshot();
  const flags = Object.entries(FLAGS as Record<string, FlagDefinition>).map(([key, flag]) => {
    // The edge answers by the same rules. The chat service and the newsroom send Flaggr their own.
    const ours = flag.surfaces.includes("web") || flag.surfaces.includes("edge");
    const answer = ours && snapshot ? evaluateFlag(snapshot.get(key), visitor, fallbackOf(key)) : null;
    return { key, flag, answer };
  });
  const flaggr = !flaggrIsConfigured() ? "not set up" : snapshot ? "answered" : "no answer";
  return { flaggr, flags };
}
