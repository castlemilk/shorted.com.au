"use client";

import { createContext, useContext, type ReactNode } from "react";

const UpliftLook = createContext(false);

/** Set by the uplift's layout. Components both looks share read it to pick their drawing. */
export function UpliftLookProvider({ children }: { children: ReactNode }) {
  return <UpliftLook.Provider value={true}>{children}</UpliftLook.Provider>;
}

/** True inside the uplift's layout, on the server and in the browser alike. */
export function useUpliftLook(): boolean {
  return useContext(UpliftLook);
}

/**
 * The same question for code that runs before React does, such as a module that starts a
 * download. Only in the browser.
 */
export function isUpliftDocument(): boolean {
  if (typeof document === "undefined") return false;
  return document.querySelector(".sh-root") !== null;
}
