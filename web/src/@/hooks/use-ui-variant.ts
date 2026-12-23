"use client";

import { useSyncExternalStore } from "react";

import { readUiVariant, type UiVariant } from "@/lib/ui-variant";

// The attribute is set once, before hydration, and never changes while the
// page lives: there is nothing to subscribe to.
const unsubscribe = () => undefined;
const subscribe = () => unsubscribe;
const serverSnapshot = (): UiVariant => "classic";

/**
 * The page's look, for client code that cannot be switched with CSS: a canvas
 * or SVG chart that picks colours in JavaScript, or behaviour after hydration.
 *
 * Use it only in components that do not render on the server (loaded with
 * `ssr: false`), or for something that is not visible on first paint: during
 * hydration it reports "classic", so a server-rendered element that depends on
 * it would flash from the classic look to the uplift.
 */
export function useUiVariant(): UiVariant {
  return useSyncExternalStore(subscribe, readUiVariant, serverSnapshot);
}
