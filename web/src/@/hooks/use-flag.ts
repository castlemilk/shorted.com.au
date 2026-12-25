"use client";

import { useQuery } from "@tanstack/react-query";
import { useSession } from "next-auth/react";
import type { BrowserFlagKey } from "@/lib/flags/registry";
import { queryKeys } from "@/lib/query-keys";

async function flagsOn(): Promise<string[]> {
  const response = await fetch("/api/flags");
  if (!response.ok) throw new Error(`/api/flags answered ${response.status}`);
  return ((await response.json()) as { on: string[] }).on;
}

/**
 * Whether a flag is on for this visitor, in a component on a page that is cached for everyone.
 * It is `false` first and until the answer comes, so draw today's version for `false` and keep
 * the change below the fold or in place: a visitor with the flag sees it swap in.
 *
 * All the flags on a page share one request, and a page that uses none makes none.
 */
export function useFlag(key: BrowserFlagKey): boolean {
  const { data: session, status } = useSession();
  const { data } = useQuery({
    queryKey: queryKeys.flags(session?.user?.id),
    queryFn: flagsOn,
    enabled: status !== "loading",
    staleTime: 30_000,
    retry: false,
  });
  return data?.includes(key) ?? false;
}
