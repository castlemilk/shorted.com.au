import "~/styles/uplift/accounts.css";
import { PauseAlert } from "~/@/components/uplift/accounts/pause-alert";

/** `/alerts/unsubscribe` in the uplift. The current one is app/alerts/unsubscribe/page.tsx. */
export { metadata } from "~/app/alerts/unsubscribe/page";

export const dynamic = "force-dynamic";

export default async function AlertUnsubscribePage({
  searchParams,
}: {
  searchParams: Promise<{ t?: string | string[] }>;
}) {
  const raw = (await searchParams).t;
  const token = (Array.isArray(raw) ? raw[0] : raw) ?? "";
  return (
    <main id="content" className="sh-page sh-page--flat">
      <PauseAlert token={token} />
    </main>
  );
}
