import type { IconName } from "./icons";

/** A section picture, night on dark pages and dawn on light ones (`assets/uplift/v1/menu`). */
export type MenuArt =
  | "developers"
  | "economy"
  | "housing"
  | "learn"
  | "pro"
  | "reports"
  | "strategies"
  | "themes";

export interface NavLink {
  label: string;
  href: string;
  /** Signed out, a plain click goes to sign-in and comes back here. */
  requiresAuth?: boolean;
}

export interface MenuItem extends NavLink {
  icon: IconName;
  desc: string;
  art: MenuArt;
  caption: string;
}

export interface Menu {
  id: "products" | "views";
  label: string;
  art: MenuArt;
  caption: string;
  items: MenuItem[];
  /** Every other page the current site's menu links, in a quiet row under the items. */
  more: NavLink[];
}

/**
 * The header's two menus and its plain links. Between them they hold every page the current
 * header links (`navigation.test.ts` compares the two), so the uplift loses no way in.
 */
export const MENUS: readonly Menu[] = [
  {
    id: "products",
    label: "Products",
    art: "pro",
    caption: "Know when the shorts move",
    items: [
      {
        label: "Premium",
        href: "/pricing",
        icon: "star",
        desc: "Alerts by email, AI chat and unlimited exports.",
        art: "pro",
        caption: "Free to look, Premium to act",
      },
      {
        label: "Alerts",
        href: "/alerts",
        icon: "alert",
        desc: "An email when a position you follow moves.",
        art: "reports",
        caption: "Hear about it first",
      },
      {
        label: "Dashboards",
        href: "/dashboards",
        requiresAuth: true,
        icon: "grid",
        desc: "Pin the charts you check every day.",
        art: "economy",
        caption: "Your morning, on one page",
      },
      {
        label: "Ask shorted",
        href: "/chat",
        requiresAuth: true,
        icon: "chat",
        desc: "Ask about shorts, ownership and housing in plain words.",
        art: "learn",
        caption: "Ask, and get the numbers",
      },
      {
        label: "API and MCP",
        href: "/docs/api",
        icon: "plug",
        desc: "Live data for your apps, and for Claude.",
        art: "developers",
        caption: "Build on the short book",
      },
    ],
    more: [
      { label: "Portfolio", href: "/portfolio", requiresAuth: true },
      { label: "Calculators", href: "/calculators" },
      { label: "Templates", href: "/templates" },
      { label: "Features", href: "/features" },
      { label: "About", href: "/about" },
      { label: "Blog", href: "/blog" },
      { label: "Technology", href: "/technology" },
      { label: "Metrics", href: "/metrics" },
    ],
  },
  {
    id: "views",
    label: "Views",
    art: "strategies",
    caption: "Every angle on the short book",
    items: [
      {
        // The anchor text matches the head query the /top hub targets.
        label: "Most shorted",
        href: "/top",
        icon: "short-interest",
        desc: "The top 100 short positions, ranked.",
        art: "reports",
        caption: "Where the bets are",
      },
      {
        label: "Screener",
        href: "/screener",
        icon: "filter",
        desc: "Filter every stock by short interest.",
        art: "strategies",
        caption: "Find your own",
      },
      {
        label: "Markets",
        href: "/market",
        icon: "chart",
        desc: "The whole short book on any date.",
        art: "economy",
        caption: "The whole book, any day",
      },
      {
        label: "Industries",
        href: "/industry",
        icon: "layers",
        desc: "Short interest by industry.",
        art: "themes",
        caption: "Where the money leans",
      },
      {
        label: "Strategies",
        href: "/strategies",
        icon: "target",
        desc: "Rule based picks with backtests.",
        art: "strategies",
        caption: "Rules, tested",
      },
      {
        label: "Themes",
        href: "/themes",
        icon: "sparkle",
        desc: "Groups of stocks that move on the same story.",
        art: "themes",
        caption: "Follow the story",
      },
      {
        label: "Ownership",
        href: "/ownership",
        icon: "holders",
        desc: "Who holds what, from holder notices.",
        art: "pro",
        caption: "Who owns what",
      },
      {
        label: "Housing",
        href: "/housing",
        icon: "housing",
        desc: "Prices and drops by suburb.",
        art: "housing",
        caption: "Street by street",
      },
      {
        label: "Economy",
        href: "/economy",
        icon: "economy",
        desc: "The numbers behind the market.",
        art: "economy",
        caption: "The bigger picture",
      },
      {
        label: "News",
        href: "/news",
        icon: "news",
        desc: "What moved, and what was said about it.",
        art: "reports",
        caption: "The story behind the move",
      },
    ],
    more: [
      { label: "All short positions", href: "/shorts" },
      { label: "Squeeze radar", href: "/squeeze-radar" },
      { label: "Battlegrounds", href: "/battlegrounds" },
      { label: "Industry intel", href: "/industry-intelligence", requiresAuth: true },
      { label: "Capital raisings", href: "/capital-raisings" },
      { label: "T+1 short flow", href: "/short-flow" },
      { label: "Cash runway", href: "/cash-runway" },
      { label: "Politicians", href: "/politicians" },
      { label: "Pulse", href: "/pulse" },
      { label: "Scans", href: "/scans" },
      { label: "Statistics", href: "/statistics" },
    ],
  },
];

export const NAV_LINKS: readonly NavLink[] = [
  { label: "Reports", href: "/reports" },
  { label: "Learn", href: "/learn" },
];

/** The member's own menu, above billing, the admin pages and signing out. */
export const MEMBER_LINKS: readonly NavLink[] = [
  { label: "Portfolio", href: "/portfolio" },
  { label: "Dashboards", href: "/dashboards" },
  { label: "Alerts", href: "/alerts" },
  { label: "Developer", href: "/developer" },
  { label: "API docs", href: "/docs/api" },
];

export interface FooterColumn {
  title: string;
  links: NavLink[];
}

/** Every link the current footer has, sorted into the uplift's four columns. */
export const FOOTER_COLUMNS: readonly FooterColumn[] = [
  {
    title: "Data",
    links: [
      { label: "Most shorted", href: "/top" },
      { label: "Market snapshots", href: "/market" },
      { label: "Squeeze radar", href: "/squeeze-radar" },
      { label: "Battlegrounds", href: "/battlegrounds" },
      { label: "Short interest scans", href: "/scans" },
      { label: "Short selling statistics", href: "/statistics" },
      { label: "T+1 short flow", href: "/short-flow" },
      { label: "Capital raisings", href: "/capital-raisings" },
      { label: "Cash runway", href: "/cash-runway" },
      { label: "Insider trading", href: "/insider-trading" },
      { label: "Seasonality", href: "/seasonality" },
      { label: "Who owns the ASX", href: "/ownership" },
      { label: "Australian investors", href: "/ownership/traders/australia" },
    ],
  },
  {
    title: "Product",
    links: [
      { label: "Features", href: "/features" },
      { label: "Pricing", href: "/pricing" },
      { label: "ASX stock picker", href: "/strategies" },
      { label: "Short backtester", href: "/strategies/short-backtest" },
      { label: "Compare stocks", href: "/compare" },
      { label: "Calculators", href: "/calculators" },
      { label: "Thematic baskets", href: "/themes" },
      { label: "Industry intelligence", href: "/industry-intelligence" },
      { label: "Dashboards", href: "/dashboards", requiresAuth: true },
      { label: "Portfolio", href: "/portfolio", requiresAuth: true },
      { label: "Templates", href: "/templates" },
      { label: "API docs", href: "/docs/api" },
    ],
  },
  {
    title: "Learn",
    links: [
      { label: "Reports", href: "/reports" },
      { label: "Market pulse", href: "/pulse" },
      { label: "Weekly digest", href: "/pulse/digest" },
      { label: "News", href: "/news" },
      { label: "Blog", href: "/blog" },
      { label: "Guides", href: "/learn" },
      { label: "Glossary", href: "/glossary" },
      { label: "FAQ", href: "/faq" },
      { label: "Methodology", href: "/methodology" },
      { label: "Company directory", href: "/directory" },
      { label: "Open data", href: "/data" },
    ],
  },
  {
    title: "Company",
    links: [
      { label: "About and founder", href: "/about" },
      { label: "Press and media", href: "/press" },
      { label: "Roadmap", href: "/roadmap" },
      { label: "Terms", href: "/terms" },
      { label: "Privacy", href: "/privacy" },
      { label: "Disclaimer", href: "/disclaimer" },
    ],
  },
];
