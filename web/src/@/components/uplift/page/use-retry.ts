"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";

/**
 * "Try again" on a page that failed. `reset` alone draws the answer the browser already has, which
 * is the failure: the page has to be asked for again as well. `busy` lasts until it has answered.
 */
export function useRetry(reset: () => void) {
  const router = useRouter();
  const [busy, startTransition] = useTransition();
  const retry = () =>
    startTransition(() => {
      router.refresh();
      reset();
    });
  return { retry, busy };
}
