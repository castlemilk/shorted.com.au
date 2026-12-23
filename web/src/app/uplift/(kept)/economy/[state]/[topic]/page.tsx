import { generateMetadata as current } from "~/app/economy/[state]/[topic]/page";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** The current `/economy/[state]/[topic]`, in the uplift. See docs/web-ui-uplift.md, "Adding a page". */
export { default } from "~/app/economy/[state]/[topic]/page";

export async function generateMetadata(props: Parameters<typeof current>[0]) {
  return withShareImage(await current(props), { alt: "Australian state economy topic data — Shorted.com.au" });
}

// Next reads these from this file's own text, so they are repeated and not re-exported.
export const revalidate = 86400;
export const maxDuration = 60;
/** None at build time: the first visitor of each makes it, so the build does not grow twice. */
export function generateStaticParams(): Array<{ state: string; topic: string }> {
  return [];
}
