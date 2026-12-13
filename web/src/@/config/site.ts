export const siteConfig = {
  name: "Shorted",
  // Site-level default title. Google currently ranks the HOMEPAGE (not /top)
  // top 3-4 for "most shorted stocks asx", so that phrase must stay leading in
  // this title — dropping it risks the ranking during re-evaluation. "Shorts
  // on the ASX" is appended because nothing on the site targeted that phrasing.
  // /top competes on the same head term with a dated, fresher title.
  fullTitle: "Most Shorted ASX Stocks — Track Shorts on the ASX | Shorted",
  // Same title without the brand suffix — for OG/Twitter cards, where the brand
  // is already shown as the site name.
  socialTitle: "Most Shorted ASX Stocks — Track Shorts on the ASX",
  url: "https://shorted.com.au",
  ogImage: "https://shorted.com.au/opengraph-image",
  // Organization logo for schema.org ImageObject.
  //
  // Points at icon-512.png, not logo.png: both are the SAME canonical mark
  // (the orange roaring bear the site header renders), but icon-512 is
  // 512x512 where logo.png is only 213x180 — and rich results render the
  // publisher logo, so the larger source is the better one.
  //
  // Eight call sites used to hardcode 512x512 while pointing at the 213x180
  // file, which was a factual error in structured data. The dimensions below
  // MUST match the real file — re-measure if the asset is ever replaced.
  //
  // NOTE: logo-minimal.png and "logo 1.svg" are a DIFFERENT mark (bear +
  // flames + down arrow) and are not part of this family.
  logo: {
    url: "https://shorted.com.au/icon-512.png",
    width: 512,
    height: 512,
  },
  description:
    "Shorting the ASX starts with the data. Official ASIC short selling data for every ASX stock — the most shorted stocks, short interest trends and charts, updated daily (T+4).",
  shortDescription:
    "Official ASIC short position data for ASX stocks. Updated daily with T+4 delay. Track the most shorted stocks on the Australian market.",
  dataDisclaimer:
    "Data sourced from ASIC and published with a T+4 trading day delay. This information is for general purposes only and does not constitute financial advice.",
  keywords: [
    "ASX short selling data",
    "shorts on the ASX",
    "shorting the ASX",
    "short the ASX",
    "ASIC short position data",
    "ASX short positions",
    "most shorted ASX stocks",
    "ASX short interest",
    "short selling Australia",
    "ASIC daily short positions",
    "short position tracker",
    "ASX short sales report",
  ],
  // X/Twitter handle — used for twitter:site + twitter:creator on every page.
  twitterHandle: "@shorted___",
  author: "Shorted Team",
  creator: "Shorted",
  publisher: "Shorted",
  links: {
    twitter: "https://twitter.com/shorted___",
    // The Shorted films: one per stock, explaining who is short and why.
    youtube: "https://www.youtube.com/@shorted-au",
    github: "https://github.com/shorted",
    // The site's RSS feed (app/feed.xml), linked from <head> and the footer.
    rss: "/feed.xml",
  },
  contact: {
    email: "support@shorted.com.au",
  },
  // The business behind the site. Surfaced on /about, in the footer, and in
  // the Organization schema so the company, its founder and its business model
  // are verifiable from the public site (reviewers such as startup programs
  // and Google's YMYL raters look for exactly this).
  company: {
    foundingDate: "2024",
    city: "Melbourne",
    region: "VIC",
    country: "AU",
    countryName: "Australia",
  },
  founder: {
    name: "Ben Ebsworth",
    jobTitle: "Founder & Engineer",
    // Author profile slug in ~/@/data/authors.ts
    profilePath: "/authors/ben-ebsworth",
    image: "https://shorted.com.au/assets/blog/authors/ben-ebsworth.jpg",
    // 224px square (2x of the 112px avatar on /about), ~11KB.
    avatar: "/assets/blog/authors/ben-ebsworth-avatar.jpg",
    website: "https://benebsworth.com",
    // The founder's own writing, on his site (the product's blog is /blog).
    blog: "https://benebsworth.com/blog/",
    linkedin: "https://www.linkedin.com/in/ben-ebsworth/",
    // Personal X handle; the product's is `twitterHandle` above.
    twitter: "https://x.com/sycli",
    twitterHandle: "@sycli",
    github: "https://github.com/castlemilk",
  },
};

export type SiteConfig = typeof siteConfig;
