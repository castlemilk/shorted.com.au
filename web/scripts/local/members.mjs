// The people of the local stack. None of them exists: their sessions are signed with this
// run's own secret, the way production signs one (../community-integration does the same).
import { encode } from "next-auth/jwt";

export const COOKIE = "__Secure-next-auth.session-token";
export const MEMBERS = {
  /** Premium, with a portfolio, favourites, alerts, a chat and saved strategies. */
  member: { id: "local-member", name: "Sam Sample", email: "sam@example.test" },
  /** Signed up last week, no plan, nothing saved. */
  free: { id: "local-free", name: "Fran Free", email: "fran@example.test" },
};
const DAY = 86_400;

export async function sessionCookie(who, secret) {
  const person = MEMBERS[who];
  if (!person) throw new Error(`No member called ${who}: there is ${Object.keys(MEMBERS).join(" and ")}`);
  const { id, name, email } = person;
  return encode({ secret, salt: COOKIE, maxAge: DAY, token: { id, sub: id, name, email, emailVerified: true, isAdmin: false } });
}
