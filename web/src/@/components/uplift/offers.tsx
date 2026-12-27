"use client";

import { lazy, Suspense, type ReactNode } from "react";
import { useSession } from "next-auth/react";
import { useUpliftLook } from "./look";

/**
 * An offer, kept from someone who already has what it offers. The page stays static: the browser
 * takes the offer away once it knows the visitor, from the same answers the header reads. Outside
 * the uplift both draw the offer as it is, so a page the two looks share can use them.
 */
export interface Offer {
  children: ReactNode;
  /** What to show in its place. */
  instead?: ReactNode;
}

/** An offer of an account, for a visitor without one. */
export function AccountOffer(offer: Offer) {
  return useUpliftLook() ? <ForGuests {...offer} /> : offer.children;
}

/** An offer of Premium, for anyone not on it. */
export function PremiumOffer(offer: Offer) {
  return useUpliftLook() ? <ForFree {...offer} /> : offer.children;
}

function ForGuests({ children, instead = null }: Offer) {
  return useSession().data?.user ? instead : children;
}

/** Only a member can hold Premium, so only a member's browser fetches the code that asks. */
const ForFreeMembers = lazy(() => import("./offer-for-free-members"));

function ForFree(offer: Offer) {
  if (!useSession().data?.user) return offer.children;
  return (
    <Suspense fallback={offer.children}>
      <ForFreeMembers {...offer} />
    </Suspense>
  );
}
