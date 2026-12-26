import { lookupAccountVerification } from "~/server/account-verification";
import { auth } from "~/server/auth";

/**
 * The signed-in account's address when it still has to be verified. Null for a verified
 * account, one that signs in another way, or one that cannot be read.
 */
export async function unverifiedEmail(): Promise<string | null> {
  const session = await auth();
  const uid = session?.user?.id;
  if (!uid) return null;

  const account = await lookupAccountVerification(uid);
  if (!account || account.verified || !account.hasPassword) return null;
  return account.email;
}
