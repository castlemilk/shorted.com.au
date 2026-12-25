import type { ReactNode } from "react";
import { PLANS } from "~/@/config/pricing";

/** The comparison and the questions on /pricing, which both looks draw. */
export const PRICING_COMPARISON = [
  {
    capability: "ASIC short positions (2010–present)",
    free: "Full history",
    premium: "Full history",
  },
  {
    capability: "Short-squeeze calculators & backtester",
    free: "Included",
    premium: "Included",
  },
  {
    capability: "CSV, JSON & Markdown exports",
    free: "Up to 5 / 30 days (signed in)",
    premium: "Unlimited",
  },
  {
    capability: "Email short-interest alerts",
    free: "Weekly digest only",
    premium: "Up to 50 active monitors (daily or weekly)",
  },
  {
    capability: "AI research chat",
    free: "Not included",
    premium: "40 / 24h · 600 / 30d",
  },
  {
    capability: "Signed-in browse rate limit",
    free: "120 req/min · 10,000/mo",
    premium: "No limit",
  },
  {
    capability: "MCP alerts & API tokens",
    free: "Read-only MCP",
    premium: "Alerts via MCP + API tokens",
  },
] as const;

export const PRICING_QUESTIONS: readonly { question: string; answer: ReactNode }[] = [
  {
    question: "Can I cancel anytime?",
    answer:
      "Yes. Cancel in two clicks from the Stripe billing portal and keep access until the end of your paid billing period.",
  },
  {
    question: "How fresh is the ASIC short data?",
    answer:
      "ASIC publishes daily aggregated short positions with a mandatory T+4 trading day delay. Shorted syncs each release automatically.",
  },
  {
    question: "Do promo codes work at checkout?",
    answer:
      "Yes. Enter any valid promotion code on the Stripe Checkout screen before confirming payment.",
  },
  {
    question: "What is the difference from API Access?",
    answer: (
      <>
        {PLANS.premium.name} covers web alerts, AI chat and unlimited exports.{" "}
        {PLANS.apiAccess.name} raises programmatic API quotas for scripts and quant pipelines.
      </>
    ),
  },
];
