import "~/styles/uplift/accounts.css";
import {
  readAuthorizationRequest,
  type SearchParams,
} from "~/app/oauth/authorize/authorization-request";
import { Consent } from "~/@/components/uplift/accounts/consent";

/** `/oauth/authorize` in the uplift. The current one, and why it is dynamic, is app/oauth/authorize/page.tsx. */
export { metadata } from "~/app/oauth/authorize/page";

export const dynamic = "force-dynamic";

export default async function AuthorizePage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  return (
    <main id="content" className="sh-page sh-page--flat sh-consent">
      <Consent {...await readAuthorizationRequest(searchParams)} />
    </main>
  );
}
