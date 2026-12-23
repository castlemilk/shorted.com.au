"use client";

import type { ReactNode } from "react";

import { readUiVariant, type UiVariant } from "@/lib/ui-variant";

/**
 * One look's tree of the site chrome. The chrome differs in structure between
 * today's site ("classic") and the uplift, so the root layout's mounts
 * (app/conditional-header, app/conditional-footer) render BOTH trees into the
 * shared HTML, each in a `display: contents` wrapper that CSS hides under the
 * other look (`.ui-classic-only`, `.ui-uplift-only`, in globals.css). The
 * server cannot know the look (ISR pages read no cookie), so it renders both,
 * inline, exactly as each would render alone.
 *
 * In the browser the look is known before React starts (the head script sets
 * `<html data-ui>`), so the tree of the other look renders as an empty
 * `dangerouslySetInnerHTML` wrapper with `suppressHydrationWarning`. React
 * hydrates the wrapper and never looks inside it: the hidden tree's server HTML
 * stays as it is, and none of its components run in the browser (no effects,
 * no listeners, no Cmd+K). The visible tree hydrates in place, as it did when
 * it was the only one.
 *
 * Both trees' modules are in the bundle. Fetching only the visible one would
 * need a Suspense boundary around each tree, and React 19.2's server renderer
 * moves any boundary over 500 bytes in a shell over 12.8 kB out of line: the
 * header and footer would arrive in a hidden <div> at the end of the document
 * and be swapped in by a script on a later animation frame, which is not
 * today's page. Measured on /top (2026-12-18): both headers and footers were
 * outlined (S:0, S:1, S:4, S:5).
 */
let pageLook: UiVariant | null = null;

/**
 * The page's look, read once, at the first render in the browser (hydration,
 * when the head script has set the attribute) and kept for the page's life.
 * React 19 strips `<html data-ui>` when a render falls back to the client from
 * the root; a later read could then pick the wrong tree, and the CSS (once
 * ui-variant-attribute puts the attribute back) would hide the only one drawn.
 *
 * Exported so that whatever restores the attribute restores THIS look, not
 * the cookie's: the cookie can change under an open tab (another tab's page
 * load sets it, or the kill switch deletes it), and a restore that followed it
 * would show the tree this page never drew. On the server it answers
 * "classic" and latches nothing (module state there is shared by requests).
 */
export function lookOfPage(): UiVariant {
  if (typeof window === "undefined") return "classic";
  if (pageLook === null) pageLook = readUiVariant();
  return pageLook;
}

/** Test hook: forget the latched look, as a new page would. */
export function forgetLookOfPage(): void {
  pageLook = null;
}

export function LookOnly({ look, children }: { look: UiVariant; children: ReactNode }) {
  const className = look === "uplift" ? "ui-uplift-only contents" : "ui-classic-only contents";
  if (typeof window !== "undefined" && lookOfPage() !== look) {
    return <div className={className} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: "" }} />;
  }
  return <div className={className}>{children}</div>;
}
