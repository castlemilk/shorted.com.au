/**
 * The home page's metadata, Dataset JSON-LD and LLM meta, shared by the two
 * homes: today's page (`app/page.tsx`) and the uplift twin
 * (`app/uplift/home/page.tsx`, served at "/" when the uplift is on). Both
 * answer at "/", so a search engine and a share card see the same document
 * head whichever look the visitor gets.
 *
 * Each page still declares its own `alternates` with the canonical literal
 * (`root-canonical.test.ts` reads it from the page source), and each keeps the
 * Dataset element in its own JSX (`home-dataset-date.test.tsx` walks it there),
 * dated by the ASIC report its own ranking read runs to.
 */
import type { Metadata } from "next";
import { siteConfig } from "~/@/config/site";
import { brandImages } from "~/@/lib/seo/brand-images";

/** Everything in the home page's metadata but `alternates`. */
export const homeMetadata = {
  // absolute: the root layout template is `%s | Shorted` and fullTitle already
  // carries the brand suffix — without absolute the page renders "… | Shorted | Shorted".
  title: { absolute: siteConfig.fullTitle },
  description: siteConfig.description,
  keywords: siteConfig.keywords,
  openGraph: {
    title: siteConfig.socialTitle,
    description: siteConfig.description,
    url: siteConfig.url,
    siteName: siteConfig.name,
    type: "website",
    locale: "en_AU",
    images: [
      {
        url: siteConfig.ogImage,
        width: 1200,
        height: 630,
        alt: "Shorted - Official ASIC Short Position Data for ASX Stocks",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    site: siteConfig.twitterHandle,
    creator: siteConfig.twitterHandle,
    title: siteConfig.socialTitle,
    description: siteConfig.description,
    images: [siteConfig.ogImage],
  },
} satisfies Metadata;

/** The home page's hreflang alternates (beside its canonical). */
export const homeLanguages = {
  "en-AU": siteConfig.url,
  "x-default": siteConfig.url,
};

/** The Dataset JSON-LD's fixed fields; each page adds `dateModified`. */
export const homeDataset = {
  name: "ASIC Short Position Data for ASX Stocks",
  description:
    "Short selling positions for ASX-listed securities, compiled from ASIC daily short position reports with historical coverage from June 2010.",
};

/** The LLMMeta props of the home page. */
export const homeLlmMeta: {
  title: string;
  description: string;
  keywords: string[];
  dataSource: string;
  dataFrequency: string;
  content: string;
  image: typeof brandImages;
} = {
  title: "Most Shorted ASX Stocks — Official ASIC Short Selling Data",
  description:
    "Track short selling positions on the ASX using official ASIC data. Free daily updates, interactive charts, industry heatmaps, and analysis of the most shorted Australian stocks.",
  keywords: [
    "ASIC short position data",
    "ASX short positions",
    "most shorted ASX stocks",
    "short selling Australia",
    "ASX short interest",
  ],
  dataSource: "ASIC",
  dataFrequency: "daily",
  content: "homepage",
  image: brandImages,
};
