import { getProviders, signIn } from "next-auth/react";

/** The site did not answer, so nobody was refused: whoever is signing in can try again. */
export class SiteUnreachableError extends Error {
  constructor() {
    super("We could not reach Shorted. Check your connection, then try again.");
    this.name = "SiteUnreachableError";
  }
}

/**
 * Throws when the site cannot answer. next-auth's `signIn` asks for its providers first, and
 * when that fails it leaves for an error page, even with `redirect: false`: what was typed is
 * lost, and offline the browser's own error page is all there is to see.
 */
export async function assertSiteAnswers(): Promise<void> {
  if (!(await getProviders())) throw new SiteUnreachableError();
}

/** Signs in on this page, or throws `SiteUnreachableError` and stays on it. */
export async function signInOnThisPage(options: {
  idToken?: string;
  email?: string | null;
  password?: string;
  callbackUrl: string;
}) {
  await assertSiteAnswers();
  return signIn("credentials", { ...options, redirect: false });
}
