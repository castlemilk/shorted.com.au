"use client";

import { useQuery } from "@tanstack/react-query";
import { useSession } from "next-auth/react";
import type { BrowserFlagKey, FLAGS } from "@/lib/flags/registry";
import { queryKeys } from "@/lib/query-keys";

async function flagsOn(): Promise<string[]> {
  const response = await fetch("/api/flags");
  if (!response.ok) throw new Error(`/api/flags answered ${response.status}`);
  return ((await response.json()) as { on: string[] }).on;
}

/**
 * Whether a flag is on for this visitor, in a component on a page that is cached for everyone.
 * It is `fallback` first, until the answer comes, and when none does: the flag's own fallback in
 * the registry, written here because the registry does not belong in a visitor's download. So
 * draw today's version for it, and keep the change below the fold or in place: it swaps in.
 *
 * All the flags on a page share one request, and a page that uses none makes none. With `ask`
 * false nothing is asked yet: use it for what is hidden until someone opens it.
 */
export function useFlag<Key extends BrowserFlagKey>(
  key: Key,
  fallback: (typeof FLAGS)[Key]["fallback"],
  { ask = true }: { ask?: boolean } = {},
): boolean {
  const { data: session, status } = useSession();
  const { data } = useQuery({
    queryKey: queryKeys.flags(session?.user?.id),
    queryFn: flagsOn,
    enabled: ask && status !== "loading",
    staleTime: 30_000,
    retry: false,
  });
  return data ? data.includes(key) : fallback;
}
