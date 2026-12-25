import { evaluateFlag, type FlagVisitor } from "./evaluate";
import { fallbackOf, FLAGS, type FlagDefinition } from "./registry";
import { flagSnapshot } from "./snapshot";

/** The keys marked `inBrowser` in the registry. */
export function browserFlagKeys(flags: Record<string, FlagDefinition> = FLAGS): string[] {
  return Object.keys(flags).filter((key) => flags[key]?.inBrowser);
}

/** Which of `keys` are on for this visitor. A flag that is off is not named. */
export async function browserFlagsOn(keys: string[], visitor: FlagVisitor): Promise<string[]> {
  if (keys.length === 0) return [];
  const flags = await flagSnapshot();
  return keys.filter((key) => evaluateFlag(flags?.get(key), visitor, fallbackOf(key)).value);
}
