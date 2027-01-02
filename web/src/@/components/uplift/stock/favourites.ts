"use client";

import { useEffect, useSyncExternalStore } from "react";
import { useSession } from "next-auth/react";
import { listFavourites } from "~/app/actions/favourites";

/**
 * The member's favourite stocks, read once and shared by every star and by the search. `null`
 * until they are known, and when they could not be read.
 */
let codes: readonly string[] | null = null;
let owner: string | null = null;
let reading = false;
/** Counts the changes made here, so an answer from before the latest one is not shown. */
let change = 0;
const listeners = new Set<() => void>();

function publish(next: readonly string[] | null) {
  codes = next;
  listeners.forEach((listener) => listener());
}
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export function useFavourites(ask = true): { codes: readonly string[] | null } {
  const { data: session } = useSession();
  const user = session?.user?.id ?? session?.user?.email ?? null;
  const now = useSyncExternalStore(
    subscribe,
    () => codes,
    () => null,
  );
  useEffect(() => {
    if (user !== owner) {
      owner = user;
      reading = false;
      if (codes) publish(null);
    }
    if (!user || !ask || codes !== null || reading) return;
    reading = true;
    const asked = change;
    listFavourites()
      .then((next) => {
        if (owner === user && asked === change) publish(next);
      })
      .catch(() => {
        // Not known: the star stays empty and can be pressed, and the next page asks again.
        reading = false;
      });
  }, [user, ask]);
  return { codes: user && user === owner ? now : null };
}

/** One save at a time, so that two quick presses end as the second. */
let saving: Promise<unknown> = Promise.resolve();
let busy = 0;

/**
 * Answers the favourites as they now are, or null when the change was not saved. `keepalive`: the
 * star is filled before this is done, and a member who leaves at once has pressed it all the same.
 */
async function send(code: string, on: boolean): Promise<string[] | null> {
  try {
    const response = await fetch("/api/favourites", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code, on }),
      keepalive: true,
    });
    return response.ok ? ((await response.json()) as { codes: string[] }).codes : null;
  } catch {
    return null;
  }
}

/** Changes the star at once, and changes it back when it could not be saved. */
export async function saveFavourite(code: string, on: boolean): Promise<boolean> {
  const before = codes;
  const user = owner;
  const mine = ++change;
  const without = (codes ?? []).filter((other) => other !== code);
  publish(on ? [...without, code] : without);
  const sent = busy ? saving.then(() => send(code, on)) : send(code, on);
  busy += 1;
  saving = sent;
  const next = await sent;
  busy -= 1;
  if (mine === change && user === owner) publish(next ?? before);
  return next !== null;
}
