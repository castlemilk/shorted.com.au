"use client";

import type { ReactNode } from "react";

/**
 * Holds what Next puts inside a layout's own element.
 *
 * On a slow line that part can arrive after React has begun taking over the page. The React in
 * Next 15 loses its place when the late part sits straight inside an element: it throws the
 * server's page away and draws it all again (error 418, "HTML"). Inside a component it waits and
 * carries on. The React in Next 16 has the fix (`replaySuspendedUnitOfWork`), so this can go when
 * the site moves to it.
 */
export function Slot({ children }: { children: ReactNode }) {
  return children;
}
