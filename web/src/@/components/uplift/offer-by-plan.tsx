"use client";

import { useSubscription } from "~/@/hooks/use-subscription";
import type { Offer } from "./offers";

/** The part of PremiumOffer that reads the member's plan, in a file of its own: see offer-by-visitor.tsx. */
export default function OfferByPlan({ children, instead = null }: Offer) {
  const { isPremium, failed } = useSubscription();
  if (isPremium) return instead;
  // A plan that could not be read may be the one on offer.
  return failed ? null : children;
}
