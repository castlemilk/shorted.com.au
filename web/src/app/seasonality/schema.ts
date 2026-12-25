import { siteConfig } from "~/@/config/site";

export const articleSchema = {
  "@context": "https://schema.org",
  "@type": "Article",
  headline:
    "ASX Short Interest Seasonality: Calendar Patterns in Short Selling",
  description:
    "Reference guide to seasonal patterns in short interest on the ASX — earnings windows, dividend dislocations, commodity cycles, tax-loss selling, and EOFY effects.",
  url: `${siteConfig.url}/seasonality`,
  datePublished: "2026-04-24",
  dateModified: "2026-04-24",
  inLanguage: "en-AU",
  author: [
    {
      "@type": "Person",
      name: "Shorted AI Research",
      jobTitle: "Market Research",
      worksFor: {
        "@type": "Organization",
        name: siteConfig.name,
        url: siteConfig.url,
      },
    },
    {
      "@type": "Organization",
      name: siteConfig.name,
      url: siteConfig.url,
    },
  ],
  publisher: {
    "@type": "Organization",
    name: siteConfig.name,
    url: siteConfig.url,
    logo: { "@type": "ImageObject", url: siteConfig.ogImage },
  },
  mainEntityOfPage: `${siteConfig.url}/seasonality`,
  about: [
    { "@type": "Thing", name: "ASX short interest" },
    { "@type": "Thing", name: "Seasonality" },
    { "@type": "Thing", name: "ASIC short position reports" },
  ],
};

export const faqSchema = {
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: [
    {
      "@type": "Question",
      name: "What is seasonality in short interest?",
      acceptedAnswer: {
        "@type": "Answer",
        text: "Seasonality describes recurring, calendar-driven patterns in short interest — for example, a tendency for short positions in retail stocks to rise ahead of a first-half or full-year earnings report, or for resource stocks to track commodity-demand cycles. Seasonality is a tendency, not a rule; it can be overwhelmed by stock-specific news in any given cycle.",
      },
    },
    {
      "@type": "Question",
      name: "Why does short interest rise during ASX earnings season?",
      acceptedAnswer: {
        "@type": "Answer",
        text: "ASX full-year results cluster in August and half-year results in February. Funds taking directional views ahead of results often build short positions in the weeks leading in, which shows up in ASIC's daily short position reports as elevated short interest percentages over July–August and January–February.",
      },
    },
    {
      "@type": "Question",
      name: "How do dividend dates affect short interest?",
      acceptedAnswer: {
        "@type": "Answer",
        text: "Holders of short positions on the ex-dividend date are liable to pay the dividend to the lender. Some funds close shorts before ex-date to avoid this cost, while arbitrage strategies may open positions around ex-date to capture franking and timing inefficiencies. ASX index heavyweights with large semi-annual dividends (banks, Telstra, Woolworths) tend to show the clearest effect.",
      },
    },
    {
      "@type": "Question",
      name: "What is tax-loss selling and how does it interact with short interest?",
      acceptedAnswer: {
        "@type": "Answer",
        text: "Australian investors commonly crystallise capital losses before 30 June to offset gains in the same financial year. Stocks that have underperformed year-to-date often see elevated selling pressure in May–June, and short sellers may pile into known weak names anticipating further weakness. Short interest on poorly performing stocks tends to peak in late June before unwinding into July.",
      },
    },
    {
      "@type": "Question",
      name: "Do commodity cycles drive seasonality in resource stocks?",
      acceptedAnswer: {
        "@type": "Answer",
        text: "Yes — ASX-listed miners, energy producers, and agricultural companies often have short interest that moves with the underlying commodity's own seasonality. Iron ore, thermal coal, LNG, wheat, and beef all have demand cycles tied to Chinese steel production, northern-hemisphere winter, or harvest windows, and short positioning in ASX stocks tends to echo those cycles.",
      },
    },
    {
      "@type": "Question",
      name: "How do I see seasonality for a specific stock?",
      acceptedAnswer: {
        "@type": "Answer",
        text: "Open the stock's page on Shorted — the short position trend chart shows multi-year history from ASIC reports. Look for repeating peaks and troughs around the same months each year. Shorted also publishes weekly and monthly reports that aggregate movers in each window so you can see sector-level seasonal effects over time.",
      },
    },
    {
      "@type": "Question",
      name: "Is seasonality reliable enough to trade on?",
      acceptedAnswer: {
        "@type": "Answer",
        text: "Seasonality is a statistical tendency, not a guarantee. Past patterns do not guarantee future behaviour, and individual stock fundamentals or macro shocks routinely override seasonal effects. Shorted publishes ASIC data as reference material only and does not provide financial advice — see our disclaimer.",
      },
    },
  ],
};
