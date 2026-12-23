import type { LucideIcon } from "lucide-react";
import {
  Bell,
  ChartLine,
  ChartNoAxesColumnDecreasing,
  ChartPie,
  Gauge,
  House,
  Layers2,
  LayoutGrid,
  ListFilter,
  MessageSquare,
  Plug,
  Sparkles,
  Star,
  Target,
  Users,
} from "lucide-react";

/**
 * The site's navigation, in one place: the header's two menus and its bar
 * links, the account menu, and the footer's columns. Edit here; the header,
 * the mobile sheet and the footer all read these lists.
 *
 * Every chrome link keeps its real destination in `href`. A `requiresAuth`
 * link stays a real link (a crawler and a modified click see the page itself);
 * only a plain left click from a signed-out visitor is sent to sign in first.
 */

export interface SiteNavItem {
  title: string;
  href: string;
  /** One line under the title in a menu panel. */
  description?: string;
  icon?: LucideIcon;
  /** Signed-out visitors are sent to sign in on a plain click. */
  requiresAuth?: boolean;
}

export interface SiteNavMenu {
  id: "products" | "views";
  label: string;
  /** The art card's line while no item is under the pointer or focus. */
  caption: string;
  items: readonly SiteNavItem[];
  /** The "all" link under the items. */
  all: { title: string; href: string };
  /** Two columns of items in the panel. */
  wide?: boolean;
}

export const PRODUCTS_MENU: SiteNavMenu = {
  id: "products",
  label: "Products",
  caption: "Know when the shorts move.",
  all: { title: "See plans", href: "/pricing" },
  items: [
    { title: "Premium", href: "/pricing", icon: Star, description: "AI chat and short-interest alerts by email." },
    { title: "Alerts", href: "/alerts", icon: Bell, description: "Hear by email when a short position crosses your line." },
    { title: "Dashboards", href: "/dashboards", icon: LayoutGrid, description: "Pin the charts you check every day.", requiresAuth: true },
    { title: "Ask shorted", href: "/chat", icon: MessageSquare, description: "Ask about shorts, ownership and housing in plain words.", requiresAuth: true },
    { title: "API and MCP", href: "/docs/api", icon: Plug, description: "Live data for your apps, and for Claude." },
  ],
};

export const VIEWS_MENU: SiteNavMenu = {
  id: "views",
  label: "Views",
  caption: "Every angle on the short book.",
  wide: true,
  all: { title: "All stocks", href: "/stocks" },
  items: [
    { title: "Top shorted", href: "/top", icon: ChartNoAxesColumnDecreasing, description: "The 100 most shorted stocks, ranked." },
    { title: "All positions", href: "/shorts", icon: ChartPie, description: "Every reported short position, ranked." },
    { title: "Markets", href: "/market", icon: ChartLine, description: "The whole short book on any date." },
    { title: "Industries", href: "/industry", icon: Layers2, description: "Short interest by industry." },
    { title: "Strategies", href: "/strategies", icon: Target, description: "Rule based picks with backtests." },
    { title: "Themes", href: "/themes", icon: Sparkles, description: "Groups of stocks that move on the same story." },
    { title: "Ownership", href: "/ownership", icon: Users, description: "Who holds what, from holder notices." },
    { title: "Screener", href: "/screener", icon: ListFilter, description: "Filter every stock by short interest." },
    { title: "Housing", href: "/housing", icon: House, description: "Prices and drops by suburb." },
    { title: "Economy", href: "/economy", icon: Gauge, description: "The numbers behind the market." },
  ],
};

export const SITE_MENUS: readonly SiteNavMenu[] = [PRODUCTS_MENU, VIEWS_MENU];

/** The plain links in the bar, after the two menus. */
export const BAR_LINKS: readonly SiteNavItem[] = [
  { title: "Reports", href: "/reports" },
  { title: "Learn", href: "/learn" },
  { title: "MCP", href: "/blog/shorted-mcp-server", icon: Plug },
];

/** The signed-in account menu, in order. Admin links show for admins only. */
export const ACCOUNT_LINKS: readonly SiteNavItem[] = [
  { title: "My Portfolio", href: "/portfolio" },
  { title: "Dashboards", href: "/dashboards" },
  { title: "Developer", href: "/developer" },
  { title: "API Documentation", href: "/docs/api" },
];

export const ADMIN_LINKS: readonly SiteNavItem[] = [
  { title: "Admin: Sync Status", href: "/admin" },
  { title: "Admin: Enrichments", href: "/admin/enrichments" },
  { title: "Admin: Politician records", href: "/admin/register/politicians" },
  { title: "Admin: Register review", href: "/admin/register/securities" },
  { title: "Admin: Market moves tokens", href: "/admin/market-moves" },
  { title: "Admin: Private API docs", href: "/admin/api-docs" },
];

export interface FooterColumn {
  title: string;
  links: readonly SiteNavItem[];
}

/**
 * The footer's columns. They carry every destination the header and footer
 * have ever linked, so no page loses its sitewide, crawlable link when the
 * header's menus are closed. The release smoke clicks the first visible link
 * named "Top shorted" and expects /top: keep it first in Data.
 */
export const FOOTER_COLUMNS: readonly FooterColumn[] = [
  {
    title: "Data",
    links: [
      { title: "Top shorted", href: "/top" },
      { title: "All positions", href: "/shorts" },
      { title: "All stocks", href: "/stocks" },
      { title: "Company directory", href: "/directory" },
      { title: "Markets", href: "/market" },
      { title: "Industries", href: "/industry" },
      { title: "Who owns the ASX", href: "/ownership" },
      { title: "Australian investors", href: "/ownership/traders/australia" },
      { title: "Politicians", href: "/politicians" },
      { title: "Insider trading", href: "/insider-trading" },
      { title: "Housing", href: "/housing" },
      { title: "Economy", href: "/economy" },
      { title: "Statistics", href: "/statistics" },
      { title: "Seasonality", href: "/seasonality" },
    ],
  },
  {
    title: "Tools",
    links: [
      { title: "Screener", href: "/screener" },
      { title: "Stock picker", href: "/strategies" },
      { title: "Short backtester", href: "/strategies/short-backtest" },
      { title: "Squeeze radar", href: "/squeeze-radar" },
      { title: "Battlegrounds", href: "/battlegrounds" },
      { title: "Short interest scans", href: "/scans" },
      { title: "Capital raisings", href: "/capital-raisings" },
      { title: "T+1 short flow", href: "/short-flow" },
      { title: "Cash runway", href: "/cash-runway" },
      { title: "Industry intelligence", href: "/industry-intelligence" },
      { title: "Themes", href: "/themes" },
      { title: "Compare stocks", href: "/compare" },
      { title: "Calculators", href: "/calculators" },
      { title: "Templates", href: "/templates" },
    ],
  },
  {
    title: "Product",
    links: [
      { title: "Pricing", href: "/pricing" },
      { title: "Features", href: "/features" },
      { title: "Alerts", href: "/alerts" },
      { title: "Dashboards", href: "/dashboards", requiresAuth: true },
      { title: "Portfolio", href: "/portfolio", requiresAuth: true },
      { title: "Ask shorted", href: "/chat", requiresAuth: true },
      { title: "Market pulse", href: "/pulse" },
      { title: "Weekly digest", href: "/pulse/digest" },
      { title: "API docs", href: "/docs/api" },
      { title: "MCP for Claude", href: "/blog/shorted-mcp-server" },
      { title: "Open data", href: "/data" },
    ],
  },
  {
    title: "Learn",
    links: [
      { title: "Reports", href: "/reports" },
      { title: "News", href: "/news" },
      { title: "Blog", href: "/blog" },
      { title: "Learn", href: "/learn" },
      { title: "Methodology", href: "/methodology" },
      { title: "Glossary", href: "/glossary" },
      { title: "FAQ", href: "/faq" },
    ],
  },
  {
    title: "Company",
    links: [
      { title: "About", href: "/about" },
      { title: "Press", href: "/press" },
      { title: "Roadmap", href: "/roadmap" },
      { title: "Technology", href: "/technology" },
      { title: "Metrics", href: "/metrics" },
      { title: "Privacy", href: "/privacy" },
      { title: "Terms", href: "/terms" },
      { title: "Disclaimer", href: "/disclaimer" },
    ],
  },
];

/**
 * The register-of-interests takedown switch, as the chrome sees it.
 *
 * POLITICIAN_INTERESTS_ENABLED is a takedown control, not a feature flag: it is
 * ON by default and exists so a contested surface can be withdrawn quickly; a
 * link left pointing at the emptied page would invite a reader, mid-takedown,
 * to look at a page about named individuals that we have deliberately emptied.
 * Only an explicit falsey value hides the link, matching registerEnabled() in
 * politicians.go exactly. Read from a NEXT_PUBLIC_ variable so client chrome
 * can see it.
 */
export function politicianInterestsEnabled(): boolean {
  switch ((process.env.NEXT_PUBLIC_POLITICIAN_INTERESTS_ENABLED ?? "").trim().toLowerCase()) {
    case "false":
    case "0":
    case "no":
    case "off":
      return false;
    default:
      return true;
  }
}

/** The footer's columns with the politicians link removed when the switch is off. */
export function footerColumns(politiciansOn = politicianInterestsEnabled()): readonly FooterColumn[] {
  if (politiciansOn) return FOOTER_COLUMNS;
  return FOOTER_COLUMNS.map((column) => ({
    ...column,
    links: column.links.filter((link) => !link.href.startsWith("/politicians")),
  }));
}

/**
 * Whether the open page is `href` or sits inside it. "/" matches the home page
 * only: every path starts with "/", so a prefix test would light Home on every
 * page. A section stays lit on its own sub-pages ("/ownership/map") but not on
 * a sibling that merely shares the prefix ("/ownershipx").
 */
export function isActivePath(pathname: string | null | undefined, href: string): boolean {
  // An empty href is no destination at all: every path starts with "".
  if (!href || !pathname) return false;
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

/**
 * The item a page belongs to inside a menu: the longest href that matches, so
 * /strategies/short-backtest lights Strategies, and a page two items share
 * ("/pricing" is Premium's and the menu's "See plans") lights the first.
 */
export function activeItemHref(pathname: string | null | undefined, items: readonly SiteNavItem[]): string | null {
  let best: string | null = null;
  for (const item of items) {
    if (isActivePath(pathname, item.href) && (best === null || item.href.length > best.length)) {
      best = item.href;
    }
  }
  return best;
}

/** Where a signed-out visitor goes when they click a locked link. */
export function signInHref(destination: string): string {
  return `/signin?callbackUrl=${encodeURIComponent(destination)}`;
}
