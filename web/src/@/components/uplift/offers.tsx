"use client";

import type { ReactNode } from "react";
import { useSession } from "next-auth/react";
import { useSubscription } from "~/@/hooks/use-subscription";
import { useUpliftLook } from "./look";

/**
 * An offer, kept from someone who already has what it offers. The page stays static: the browser
 * takes the offer away once it knows the visitor, from the same answers the header reads. Outside
 * the uplift both draw the offer as it is, so a page the two looks share can use them.
 */
interface Offer {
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

function ForFree({ children, instead = null }: Offer) {
  return useSubscription().isPremium ? instead : children;
}
