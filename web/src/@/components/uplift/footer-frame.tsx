"use client";

import type { ReactNode } from "react";
import { MinePicture } from "./mine-picture";
import { useUpliftPathname } from "./use-uplift-pathname";

/** The footer's box. The mine is the home page's own; every other page ends plainly. */
export function FooterFrame({ children }: { children: ReactNode }) {
  const pictured = useUpliftPathname() === "/";
  return (
    <footer className={pictured ? "sh-footer sh-footer--pic sh-footer--mine" : "sh-footer"}>
      {children}
      {pictured && <MinePicture />}
    </footer>
  );
}
