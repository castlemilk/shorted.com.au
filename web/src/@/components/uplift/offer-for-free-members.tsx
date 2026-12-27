"use client";

import { useSubscription } from "~/@/hooks/use-subscription";
import type { Offer } from "./offers";

/** The part of PremiumOffer that reads the member's plan, in a file of its own: see offers.tsx. */
export default function OfferForFreeMembers({ children, instead = null }: Offer) {
  return useSubscription().isPremium ? instead : children;
}
