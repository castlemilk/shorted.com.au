"use server";

import { auth } from "@/auth";
import { adminDb } from "@/lib/firebase-admin-db";
import { withFirestoreCost } from "@/lib/firestore-cost";
import { addToWatchlist, removeFromWatchlist } from "./portfolio";

/** A member's favourites are their watchlist: `watchlists/<user>`, written by ./portfolio. */
const CODE = /^[A-Z0-9]{1,6}$/;
const MAX_FAVOURITES = 100;

/** The codes only: the stored items hold Firestore times, which cannot be sent to a browser. */
export async function listFavourites(): Promise<string[]> {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) return [];
  const doc = await withFirestoreCost(
    { feature: "watchlist", collection: "watchlists", operation: "doc_get", documentsRead: 1 },
    () => adminDb.collection("watchlists").doc(userId).get(),
  );
  const items = (doc.data()?.items ?? []) as { symbol?: unknown }[];
  return items
    .map(({ symbol }) => symbol)
    .filter((code): code is string => typeof code === "string");
}

/** Adds or removes one stock. Answers the favourites as they now are, or null when not saved. */
export async function setFavourite(code: string, on: boolean): Promise<string[] | null> {
  if (typeof code !== "string" || !CODE.test(code)) return null;
  try {
    const codes = await listFavourites();
    if (codes.includes(code) === !!on) return codes;
    if (!on) {
      await removeFromWatchlist(code);
      return codes.filter((other) => other !== code);
    }
    if (codes.length >= MAX_FAVOURITES) return null;
    await addToWatchlist(code);
    return [...codes, code];
  } catch {
    // ./portfolio has logged it.
    return null;
  }
}
