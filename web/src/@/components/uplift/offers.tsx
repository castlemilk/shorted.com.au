"use client";

import { lazy, Suspense, type ReactNode } from "react";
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

/** Who is looking, in a file of its own: a page's first load carries neither the session nor the plan. */
const OfferByVisitor = lazy(() => import("./offer-by-visitor"));

function Offered({ to, ...offer }: Offer & { to: "guests" | "free" }) {
  if (!useUpliftLook()) return offer.children;
  return (
    <Suspense fallback={offer.children}>
      <OfferByVisitor to={to} {...offer} />
    </Suspense>
  );
}

/** An offer of an account, for a visitor without one. */
export function AccountOffer(offer: Offer) {
  return <Offered to="guests" {...offer} />;
}

/** An offer of Premium, for anyone not on it. */
export function PremiumOffer(offer: Offer) {
  return <Offered to="free" {...offer} />;
}
