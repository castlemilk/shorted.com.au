import type { ReactNode } from "react";

/**
 * What the consent screen says under the list of scopes, for both looks.
 *
 * users:read is read-only but reaches other people's data, so "cannot change anything in your
 * account" would undersell it.
 */
export const PERSONAL_DATA_NOTE: ReactNode = (
  <>
    This grants access to <strong>personal data</strong> about Shorted&apos;s users: account emails,
    subscriptions and the mailing list. Administrators only. Approve only if you started this
    connection yourself.
  </>
);

export interface ScopeNote {
  warning: boolean;
  body: ReactNode;
}

/**
 * The note for the write scopes a grant carries. The admin warning is for the admin server's
 * write scopes only; alerts:write is the signed-in user's own alerts, and its copy says what it
 * can and cannot do, without the admin's "spend money" caveat.
 */
export function scopeNote(scopes: readonly string[]): ScopeNote {
  if (scopes.includes("users:read")) return { warning: true, body: PERSONAL_DATA_NOTE };
  if (scopes.every((scope) => scope.endsWith(":read"))) {
    return {
      warning: false,
      body: "Read-only. It cannot change anything in your account, and this does not grant access to your billing or API keys.",
    };
  }
  if (scopes.every((scope) => scope.endsWith(":read") || scope === "alerts:write")) {
    // alerts:write is the only public write scope. Its copy is accurate for what the tools do:
    // they change the user's own alerts, read their history, and need Premium to create or resume.
    return {
      warning: false,
      body: (
        <>
          Lets this app create, pause, resume and delete <strong>your</strong> short-interest alerts,
          and read your alert history. Creating or resuming an alert needs a Premium subscription.
          Nothing is spent, and it cannot change your billing or API keys.
        </>
      ),
    };
  }
  // An admin write scope (news:publish or jobs:run): the list above names the actions,
  // and this says they change the live site.
  return {
    warning: true,
    body: (
      <>
        This grants <strong>write access</strong>: the actions listed above change the live site and
        its data, and some spend money (image generation, upstream data pulls). Administrators only.
        Approve only if you started this connection yourself.
      </>
    ),
  };
}

/**
 * Every note a grant needs. Personal data and a write scope are two warnings, and a grant that
 * carries both must show both.
 */
export function scopeNotes(scopes: readonly string[]): ScopeNote[] {
  const note = scopeNote(scopes);
  const others = scopes.filter((scope) => scope !== "users:read");
  if (others.length === scopes.length || others.every((scope) => scope.endsWith(":read"))) {
    return [note];
  }
  return [note, scopeNote(others)];
}
