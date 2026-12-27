import Current, { metadata as current } from "~/app/features/the-widow-maker/page";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** The current `/features/the-widow-maker`, in the uplift. See docs/web-ui-uplift.md, "Adding a page". */
export default function Page() {
  return (
    <main>
      <Current />
    </main>
  );
}

export const metadata = withShareImage(current, { alt: "The Widow-Maker — why betting against Australian housing keeps failing" });

// Next reads these from this file's own text, so they are repeated and not re-exported.
export const revalidate = 86400;
