import { generateMetadata as current } from "~/app/strategies/[strategy]/page";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** The current `/strategies/[strategy]`, in the uplift. See docs/web-ui-uplift.md, "Adding a page". */
export { default } from "~/app/strategies/[strategy]/page";

export async function generateMetadata(props: Parameters<typeof current>[0]) {
  return withShareImage(await current(props), { alt: "ASX stock picker strategy on Shorted.com.au" });
}

// Next reads these from this file's own text, so they are repeated and not re-exported.
export const revalidate = 21600;
export const maxDuration = 60;
