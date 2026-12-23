import type { Metadata } from "next";

import {
  readAuthorizationRequest,
  type SearchParams,
} from "./authorization-request";
import { ConsentScreen } from "./consent-screen";

/**
 * The OAuth 2.1 consent screen — the one part of the authorization server that
 * needs a browser and a human.
 *
 * An MCP client (Claude Desktop, ChatGPT, anything speaking the protocol) opens
 * this URL after discovering it in /.well-known/oauth-authorization-server. The
 * human sees which client is asking, where the credential will be delivered and
 * what it will be able to read, and either approves or declines. Approving is
 * what mints the consent ticket that Go's grant endpoint requires.
 *
 * Rendering rules, both load-bearing:
 *  - DYNAMIC. It reads searchParams and a session; there is nothing here to
 *    cache and caching it would serve one person's authorization request to
 *    another.
 *  - NOINDEX. These URLs contain a client's PKCE challenge and state. They are
 *    not content, and an indexed one is a permanent record of somebody's
 *    in-flight authorization.
 */
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Authorize access",
  robots: { index: false, follow: false },
};

export default async function AuthorizePage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { request, described, userEmail } =
    await readAuthorizationRequest(searchParams);

  return (
    <ConsentScreen
      request={request}
      described={described}
      userEmail={userEmail}
    />
  );
}
