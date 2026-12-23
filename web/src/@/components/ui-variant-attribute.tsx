"use client";

import { useLayoutEffect, type ReactNode } from "react";

import { lookOfPage } from "~/@/components/chrome/look-only";
import { UI_ATTRIBUTE, UI_UPLIFT } from "~/@/lib/ui-variant";

/**
 * Keeps <html data-ui="uplift"> on a page that was drawn in the uplift.
 *
 * The head script (uiVariantHeadScript) sets the attribute before the first
 * paint, but React owns <html>: when a render falls back to the client from
 * the root (any recoverable hydration error does it), React 19 clears the
 * element's attributes it did not render, and the page would drop to classic
 * mid-visit. A layout effect runs after that commit and before the browser
 * paints, so the attribute is back before anyone sees the change; the observer
 * covers any later strip.
 *
 * It restores the page's LATCHED look (lookOfPage, read once at the first
 * browser render), never the cookie's: the cookie can change under an open tab
 * (another tab's load, or the kill switch), and following it would hide the
 * only chrome tree this page drew. It reads the look in render, so it is
 * latched before a fallback's commit can strip the attribute; it wraps the
 * providers in <body>, so it renders before ConditionalHeader reads it. It
 * only ever adds the attribute: a classic page is never touched.
 *
 * It renders its children unchanged. A wrapper rather than a sibling, so
 * <body> keeps today's children: React derives every useId from the tree's
 * shape, and a new first child would renumber every id on every page.
 */
export function UiVariantAttribute({ children }: { children: ReactNode }) {
  const look = lookOfPage();
  useLayoutEffect(() => {
    if (look !== "uplift") return;
    const root = document.documentElement;
    const apply = () => {
      if (root.getAttribute(UI_ATTRIBUTE) !== UI_UPLIFT) root.setAttribute(UI_ATTRIBUTE, UI_UPLIFT);
    };
    apply();
    const observer = new MutationObserver(apply);
    observer.observe(root, { attributes: true, attributeFilter: [UI_ATTRIBUTE] });
    return () => observer.disconnect();
  }, [look]);
  return children;
}
