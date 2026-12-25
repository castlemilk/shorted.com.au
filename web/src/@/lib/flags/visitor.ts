import type { FlagVisitor } from "./evaluate";

/** The parts of a session token, or of a session's user, that say who someone is. */
interface SignedIn {
  id?: unknown;
  sub?: unknown;
  email?: unknown;
}

const text = (value: unknown) => (typeof value === "string" && value ? value : undefined);

/** Who a flag is asked about: the signed-in member, or nobody (`{}`) when signed out. */
export function visitorFrom(member: SignedIn | null | undefined): FlagVisitor {
  return { userId: text(member?.id) ?? text(member?.sub), email: text(member?.email) };
}
