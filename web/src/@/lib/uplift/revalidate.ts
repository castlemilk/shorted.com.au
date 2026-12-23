import { revalidatePath } from "next/cache";
import { UPLIFT_ROUTES, upliftPathFor } from "./routes";

/**
 * Expires the uplift copy of a page along with the page itself. The two are separate ISR
 * entries, so a data change that expires one by path has to name the other as well. Accepts
 * what `/api/revalidate` accepts: a public path or a route pattern with brackets.
 */
export function revalidateUpliftTwin(path: string): void {
  // The name first: "/housing/[state]/council" also has the shape of "/housing/[state]/[suburb]".
  const twin =
    UPLIFT_ROUTES.find(({ route }) => route === path) ??
    UPLIFT_ROUTES.find(({ pattern }) => pattern.test(path));
  if (!twin) return;
  // Page-typed, because a plain path expires everything beneath it on Vercel
  // (docs/caching-architecture.md). A concrete dynamic path is the exception: it is a leaf.
  if (twin.route.includes("[") && path !== twin.route) revalidatePath(upliftPathFor(path));
  else revalidatePath(upliftPathFor(twin.route), "page");
}
