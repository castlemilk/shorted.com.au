"use client";

import { lazy, Suspense } from "react";
import { useSession } from "next-auth/react";
import type { Offer } from "./offers";

/** Only a member can hold Premium, so only a member's browser fetches the code that asks. */
const OfferByPlan = lazy(() => import("./offer-by-plan"));

export default function OfferByVisitor({ to, ...offer }: Offer & { to: "guests" | "free" }) {
  if (!useSession().data?.user) return offer.children;
  if (to === "guests") return offer.instead ?? null;
  return (
    <Suspense fallback={offer.children}>
      <OfferByPlan {...offer} />
    </Suspense>
  );
}
