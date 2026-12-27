import Current, { metadata as current } from "~/app/features/page";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** The current `/features`, in the uplift. See docs/web-ui-uplift.md, "Adding a page". */
export default function Page() {
  return (
    <main>
      <Current />
    </main>
  );
}

export const metadata = withShareImage(current, { alt: "Shorted Features — ASX Short-Selling Intelligence & Dashboards" });

// Next reads these from this file's own text, so they are repeated and not re-exported.
export const revalidate = 86400;
