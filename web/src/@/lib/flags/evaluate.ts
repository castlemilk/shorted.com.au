/**
 * Answers one Flaggr boolean for one visitor, from the rules Flaggr sent. No network, no
 * imports: it runs in the site's middleware and in the Cloudflare Workers alike.
 *
 * The order is `@flaggr/evaluator`'s (skunkworq/flaggr, packages/evaluator): disabled, then
 * overrides, then targeting rules, then the default. A share of users is worked out with
 * Flaggr's own hash, so it is the same share everywhere.
 *
 * Where it differs, on purpose:
 *  - An override's identifier, and a rule on `targetingKey`, name a person by user id OR by
 *    email. Flaggr looks at the one key it is sent.
 *  - Emails match in any letter case.
 *  - A rule that needs something not written here (a schedule, a cohort, a regex, a date, a
 *    number) is skipped, and so are weighted variants. Skipping can only leave a flag at its
 *    default.
 */

export interface FlagCondition {
  property?: string;
  operator?: string;
  value?: unknown;
}

export interface FlagRule {
  conditions?: (FlagCondition | null)[] | null;
  conditionOperator?: string;
  groups?: ({ conditions?: (FlagCondition | null)[] | null } | null)[] | null;
  groupOperator?: string;
  value?: unknown;
  rolloutPercentage?: number | null;
  schedule?: unknown;
}

export interface FlagOverride {
  identifiers?: unknown;
  value?: unknown;
  priority?: number;
}

/** One flag of the snapshot Flaggr sends. */
export interface FlaggrFlag {
  key: string;
  enabled?: boolean;
  defaultValue?: unknown;
  targeting?: (FlagRule | null)[] | null;
  overrides?: (FlagOverride | null)[] | null;
}

/**
 * Who is asking. `targetingKey` decides which share of users they are in, and is the user id,
 * then the email, when it is not given. Any other property is there for a rule to match.
 */
export interface FlagVisitor {
  targetingKey?: string;
  userId?: string;
  email?: string;
  [property: string]: string | undefined;
}

export interface FlagAnswer {
  value: boolean;
  /** Why: no such flag, switched off, named in an override, matched by a rule, or none of them. */
  reason: "missing" | "disabled" | "override" | "targeting" | "default";
}

const FLAG_OPERATORS = [
  "equals",
  "not_equals",
  "in",
  "not_in",
  "contains",
  "starts_with",
  "ends_with",
];

/** Flaggr's hash: `h * 31 + code point`, in 32 bits. */
function flagHash(input: string): number {
  let hash = 0;
  for (const char of input) hash = (hash * 31 + (char.codePointAt(0) ?? 0)) | 0;
  return Math.abs(hash);
}

/** An email reads the same in any letter case. Anything else is compared as written. */
function foldEmail(value: string): string {
  return value.includes("@") ? value.toLowerCase() : value;
}

function flagVisitorNames(visitor: FlagVisitor): string[] {
  return [visitor.targetingKey, visitor.userId, visitor.email]
    .filter((name): name is string => !!name)
    .map(foldEmail);
}

function flagConditionMet(condition: FlagCondition, visitor: FlagVisitor): boolean {
  const property = condition.property ?? "";
  const fold = property === "email" ? (text: string) => text.toLowerCase() : foldEmail;
  const expected = fold(String(condition.value));
  const list = Array.isArray(condition.value) ? condition.value.map((v) => fold(String(v))) : [];
  const found = Object.prototype.hasOwnProperty.call(visitor, property)
    ? visitor[property]
    : undefined;
  const actual = found ? fold(found) : undefined;
  const names = property === "targetingKey" ? flagVisitorNames(visitor) : actual ? [actual] : [];
  switch (condition.operator) {
    case "equals":
      return names.includes(expected);
    case "not_equals":
      return !names.includes(expected);
    case "in":
      return names.some((name) => list.includes(name));
    case "not_in":
      return (
        names.length > 0 &&
        Array.isArray(condition.value) &&
        !names.some((name) => list.includes(name))
      );
    case "contains":
      return typeof condition.value === "string" && !!actual?.includes(expected);
    case "starts_with":
      return typeof condition.value === "string" && !!actual?.startsWith(expected);
    case "ends_with":
      return typeof condition.value === "string" && !!actual?.endsWith(expected);
    default:
      return false;
  }
}

function flagRuleMatches(rule: FlagRule, visitor: FlagVisitor): boolean {
  const groups = Array.isArray(rule.groups) ? rule.groups : [];
  const conditions = Array.isArray(rule.conditions) ? rule.conditions : [];
  const all = [...conditions, ...groups.flatMap((group) => group?.conditions ?? [])];
  if (rule.schedule || all.some((one) => !FLAG_OPERATORS.includes(one?.operator ?? ""))) {
    return false;
  }
  const met = (condition: FlagCondition | null) =>
    condition !== null && flagConditionMet(condition, visitor);
  if (groups.length > 0) {
    const groupMet = (group: (typeof groups)[number]) => {
      const inner = group?.conditions ?? [];
      return inner.length > 0 && inner.every(met);
    };
    return rule.groupOperator === "and" ? groups.every(groupMet) : groups.some(groupMet);
  }
  // A rule with no conditions is Flaggr's way of saying "everyone".
  if (conditions.length === 0) return true;
  return rule.conditionOperator === "or" ? conditions.some(met) : conditions.every(met);
}

/**
 * The flag's answer for this visitor. `fallback` is what an unknown flag, or one with no
 * boolean default, answers: leave it `false` unless the safe side of the flag is on.
 */
export function evaluateFlag(
  flag: FlaggrFlag | null | undefined,
  visitor: FlagVisitor = {},
  fallback = false,
): FlagAnswer {
  if (!flag || typeof flag !== "object") return { value: fallback, reason: "missing" };
  const byDefault = typeof flag.defaultValue === "boolean" ? flag.defaultValue : fallback;
  if (flag.enabled !== true) return { value: byDefault, reason: "disabled" };

  const names = flagVisitorNames(visitor);
  const overrides = (Array.isArray(flag.overrides) ? flag.overrides : [])
    .filter((override): override is FlagOverride => !!override)
    .sort((a, b) => (Number(b.priority) || 0) - (Number(a.priority) || 0));
  for (const { identifiers, value } of overrides) {
    if (!Array.isArray(identifiers)) continue;
    if (identifiers.some((id) => names.includes(foldEmail(String(id))))) {
      return { value: value === true, reason: "override" };
    }
  }

  const targetingKey = visitor.targetingKey ?? visitor.userId ?? visitor.email;
  for (const rule of Array.isArray(flag.targeting) ? flag.targeting : []) {
    if (!rule || typeof rule !== "object" || !flagRuleMatches(rule, visitor)) continue;
    const share = rule.rolloutPercentage;
    if (typeof share === "number" && share < 100) {
      // Without a key there is no share to be in.
      if (!targetingKey) continue;
      if (flagHash(`${flag.key}:rollout:${targetingKey}`) % 100 >= share) continue;
    }
    return { value: rule.value == null ? byDefault : rule.value === true, reason: "targeting" };
  }
  return { value: byDefault, reason: "default" };
}
