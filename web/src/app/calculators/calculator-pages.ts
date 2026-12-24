import { siteConfig } from "~/@/config/site";

/** What each calculator's page says about itself: its metadata, structured data and FAQ. */
export interface CalculatorPageCopy {
  url: string;
  title: string;
  description: string;
  faqs: readonly { q: string; a: string }[];
}

export const CALCULATOR_PAGES = {
  "short-squeeze": {
    url: `${siteConfig.url}/calculators/short-squeeze`,
    title: "ASX Short Squeeze & Days-to-Cover Calculator",
    description:
      "Model how many trading sessions short sellers need to unwind an ASX short position under volume-participation caps. Built for official ASIC T+4 short data.",
    faqs: [
      {
        q: "How is Days-to-Cover calculated for ASX stocks?",
        a: "Days-to-Cover divides reported ASIC short shares by the stock's 20-day average daily trading volume. Applying a realistic participation cap (for example 15%–25% of daily volume) estimates how many sessions a crowded short position takes to exit without dominating tape volume.",
      },
      {
        q: "Why does ASIC short interest carry a T+4 lag?",
        a: "Under ASIC Regulatory Guide 196, short sellers report net positions the next trading morning and ASIC publishes aggregated market totals four trading days after the trade date.",
      },
    ],
  },
  "reverse-dcf": {
    url: `${siteConfig.url}/calculators/reverse-dcf`,
    title: "ASX Reverse-DCF Valuation Calculator",
    description:
      "Solve the 10-year free-cash-flow growth rate implied by an ASX stock's current market cap and net debt, anchored to the live RBA cash rate.",
    faqs: [
      {
        q: "What does a Reverse-DCF tell you about a shorted ASX stock?",
        a: "Instead of guessing future growth, a Reverse-DCF works backward from today's enterprise value to reveal the exact 10-year annual free-cash-flow growth rate the market is already pricing in.",
      },
      {
        q: "How is the default discount rate anchored in Australia?",
        a: "The default WACC starts from the live RBA cash rate plus an Australian equity risk premium, and can be adjusted in real time to stress-test sensitivity to rate changes.",
      },
    ],
  },
  "portfolio-stress-test": {
    url: `${siteConfig.url}/calculators/portfolio-stress-test`,
    title: "ASX Portfolio Short-Exposure Stress-Tester",
    description:
      "Check how heavily shorted your ASX portfolio is. Measure weighted short interest, crowding tiers, and days-to-cover risk across your holdings using official ASIC data.",
    faqs: [
      {
        q: "How does the Portfolio Short-Exposure Stress-Tester work?",
        a: "Enter your ASX holdings and weights (or share a link) to compute your portfolio's dollar-weighted short interest, flag high-crowding positions, and export a CSV/Markdown risk summary.",
      },
      {
        q: "Can I get notified if a holding's short interest jumps?",
        a: "Yes. Click Alert next to any holding to open a pre-filled short-interest monitor on Shorted.",
      },
    ],
  },
  "dislocation-matrix": {
    url: `${siteConfig.url}/calculators/dislocation-matrix`,
    title: "ASX Short-Interest Dislocation Matrix",
    description:
      "Map ASX stocks where 1-month price momentum diverges from 4-week ASIC short-interest shifts to spot squeezes, bear traps, and crowded breakdowns.",
    faqs: [
      {
        q: "What is a short-interest dislocation?",
        a: "A dislocation occurs when short sellers increase bearish bets while the share price rallies (squeeze pressure), or when shorts aggressively cover into falling prices.",
      },
      {
        q: "Which stocks appear in the Dislocation Matrix?",
        a: "The matrix combines top-ranked ASX squeeze and divergence battlegrounds from official ASIC short reports and daily closing prices.",
      },
    ],
  },
} as const satisfies Record<string, CalculatorPageCopy>;

export type CalculatorSlug = keyof typeof CALCULATOR_PAGES;
