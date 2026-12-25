import { withShareImage } from "~/@/lib/uplift/share-image";
import { metadata as current } from "~/app/roadmap/layout";

/** The current `/roadmap`'s metadata, in the uplift. */
export { default } from "~/app/roadmap/layout";
export const metadata = withShareImage(current, { alt: "Shorted.com.au - Decode Market Sentiment", from: "" });
