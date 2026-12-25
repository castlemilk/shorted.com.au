import "~/styles/uplift/accounts.css";
import { Unsubscribe } from "~/@/components/uplift/accounts/unsubscribe";

/** `/unsubscribe` in the uplift. The current one is app/unsubscribe/page.tsx. */

export const dynamic = "force-dynamic";

export default async function UnsubscribePage({
  searchParams,
}: {
  searchParams: Promise<{ t?: string }>;
}) {
  const token = (await searchParams).t ?? "";
  return (
    <main id="content" className="sh-page sh-page--flat">
      <Unsubscribe token={token} />
    </main>
  );
}
