import { type Metadata } from "next";
import { siteConfig } from "~/@/config/site";
import { PricingContent } from "./pricing-content";
import { planPricePerMonth } from "~/@/config/pricing";

export const metadata: Metadata = {
  // The root template appends " | Shorted".
  title: "Pricing",
  description:
    `Shorted Premium is ${planPricePerMonth("premium")}: AI chat and short-interest alerts by email. Short position data, charts and reports are free.`,
  alternates: { canonical: `${siteConfig.url}/pricing` },
};

export default function PricingPage() {
  return <PricingContent />;
}
