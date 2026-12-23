import { metadata as current } from "~/app/glossary/page";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** The current `/glossary`, in the uplift. See docs/web-ui-uplift.md, "Adding a page". */
export { default } from "~/app/glossary/page";

export const metadata = withShareImage(current, { alt: "ASX Short Selling Glossary" });
