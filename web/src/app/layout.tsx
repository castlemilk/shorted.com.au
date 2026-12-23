import { IBM_Plex_Mono, Inter, Space_Grotesk } from "next/font/google";
import localFont from "next/font/local";
import "~/styles/globals.css";
// The UI uplift's component variables, after globals.css (GATE.md 3.3). Every
// rule in them is scoped under [data-ui="uplift"] or holds classic's value.
import "~/styles/uplift/controls.css";
import "~/styles/uplift/surfaces.css";
import "~/styles/uplift/chrome.css";
import "~/styles/uplift/charts.css";
import "~/styles/uplift/home.css";
import { criticalCSS } from "~/styles/critical-css";
import { discordActivityHeadScript } from "~/config/discord-activity.mjs";
import { uiVariantHeadScript } from "~/config/ui-variant.mjs";

import { cn } from "../@/lib/utils";
import { type Viewport } from "next";
import { ThemeProvider } from "~/@/components/providers";
import { PastDueBanner } from "~/@/components/billing/past-due-banner-loader";
import { ChatSidebar } from "~/@/components/chat/chat-sidebar-loader";
import { ThemeSwitcher } from "~/@/components/theme-switcher";
import { ConditionalHeader } from "./conditional-header";
import { brandLogoImageObject } from "~/@/lib/seo/brand-images";
import { ConditionalFooter } from "./conditional-footer";
import { NextAuthProvider } from "./next-auth-provider";
import { siteConfig } from "~/@/config/site";
import { Toaster } from "~/@/components/ui/toaster";
import {
  EnvironmentBanner,
  DevelopmentBanner,
} from "~/@/components/ui/environment-banner";
import { WebVitalsReporter } from "~/@/components/web-vitals-reporter";
import { Fragment, Suspense } from "react";
import { DeferredGoogleAnalytics } from "~/@/components/deferred-google-analytics";
import { CloudflareWebAnalytics } from "~/@/components/cloudflare-web-analytics";
import { FlaggrAnalytics } from "~/@/components/flaggr-analytics";
import { CloudflareJsDetections } from "~/@/components/cloudflare-js-detections";
import { JsonLd } from "~/@/components/seo/json-ld";
import { UiVariantAttribute } from "~/@/components/ui-variant-attribute";

// Client-only islands, each loaded through its "use client" loader (ssr: false),
// because a server component may not call next/dynamic with ssr: false. The
// past-due banner calls the billing actions; the chat sidebar streams over
// Connect-RPC, which breaks SSR.

// IBM Plex Mono is the app face (DESIGN.md): next/font sets it as --font-plex-mono on
// <html>, preloaded, and the --font-sans stacks read it. adjustFontFallback is off: its
// Arial face drew the triangles and arrows Plex lacks at about twice their width.
const fontMono = IBM_Plex_Mono({
  subsets: ["latin"],
  variable: "--font-plex-mono",
  weight: ["400", "500", "600", "700"],
  display: "swap",
  preload: true,
  adjustFontFallback: false,
  fallback: ["JetBrains Mono", "Fira Code", "ui-monospace", "monospace"],
});

// Newsreader - Serif display face for the editorial masthead (/news).
// Only applied via explicit `font-serif` classes — no global effect.
// Vendored locally (OFL, web/src/fonts/newsreader): next/font/google broke the
// Vercel build — Next 14.2 has no fallback-metrics entry for Newsreader and the
// gstatic fetch failed in CI. adjustFontFallback off for the same reason.
const fontSerif = localFont({
  src: [
    { path: "../fonts/newsreader/Newsreader-Variable.woff2", style: "normal", weight: "200 800" },
    { path: "../fonts/newsreader/Newsreader-Italic-Variable.woff2", style: "italic", weight: "200 800" },
  ],
  variable: "--font-serif",
  display: "swap",
  // Editorial accent face only (font-serif surfaces: /news masthead, featured
  // cards). Not preloaded: ~290KB of woff2 on EVERY route's critical path was
  // the single largest preload cost (Lighthouse LCP dependency chain); Georgia
  // fallback + swap covers the brief gap on the pages that use it.
  preload: false,
  fallback: ["Georgia", "serif"],
  adjustFontFallback: false,
});

// The UI uplift's two faces (config/ui-variant.mjs). Only the uplift reads them:
// globals.css maps --font-sans, --font-display and --font-serif onto these
// variables under [data-ui="uplift"]. Not preloaded, so classic's critical path
// stays exactly as it was (IBM Plex Mono is still the only preload); swap
// covers the uplift's first paint.
const fontInter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
  preload: false,
});

const fontSpaceGrotesk = Space_Grotesk({
  subsets: ["latin"],
  variable: "--font-space-grotesk",
  display: "swap",
  preload: false,
});

// Classic does not use Space Grotesk: its preload was removed 2026-07 (no
// classic surface set `font-display`), and classic's --font-display keeps its
// system-ui chain. The uplift's copy above is loaded on demand, never preloaded.

// The two faces' variables, under the attribute, in the inline critical style
// rather than as next/font classes on <html>: classic's <html> keeps exactly
// its two classes, and the uplift's stacks (`var(--font-inter, "Inter")`) find
// the generated family names from the first paint.
const upliftFontVariables =
  `:root[data-ui="uplift"]{--font-inter:${fontInter.style.fontFamily};` +
  `--font-space-grotesk:${fontSpaceGrotesk.style.fontFamily}}`;

export const metadata = {
  metadataBase: new URL(siteConfig.url),
  // iOS Safari can otherwise insert links into dates and numbers before React
  // hydrates, changing the server-rendered HTML beneath it.
  formatDetection: {
    telephone: false,
    date: false,
    email: false,
    address: false,
  },
  title: {
    default: siteConfig.fullTitle,
    template: `%s | ${siteConfig.name}`,
  },
  description: siteConfig.description,
  keywords: siteConfig.keywords,
  authors: [
    {
      name: siteConfig.author,
      url: siteConfig.url,
    },
  ],
  creator: siteConfig.creator,
  publisher: siteConfig.publisher,
  openGraph: {
    type: "website",
    locale: "en_AU",
    url: siteConfig.url,
    title: siteConfig.socialTitle,
    description: siteConfig.description,
    siteName: siteConfig.name,
    images: [
      {
        url: siteConfig.ogImage,
        width: 1200,
        height: 630,
        alt: "Shorted - Official ASIC short selling data for ASX stocks with T+4 delay",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: siteConfig.socialTitle,
    description: siteConfig.description,
    images: [siteConfig.ogImage],
    // Next merges `twitter` SHALLOWLY: any page that declares its own
    // `twitter` object replaces this one wholesale, so site/creator have to
    // be repeated on every page that overrides it — they are.
    site: siteConfig.twitterHandle,
    creator: siteConfig.twitterHandle,
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-video-preview": -1,
      "max-image-preview": "large",
      "max-snippet": -1,
    },
  },
  verification: {
    google: "jk574DQKIqA97yDXw873BVts2Z9Yz_FxmGZCmXYsv9c",
  },
  // No `alternates` here on purpose. Next merges metadata per segment, so a
  // canonical (or hreflang set) declared in the root layout is inherited by
  // every page that does not declare its own, and each of those pages then
  // tells Google it is a copy of the homepage. Found 2026-10-15 on /pricing
  // and /terms (OpenSEO crawl) and, from the code, /docs/api and its
  // children, /developer, /alerts and more. Each page names its own canonical
  // (the homepage does in app/page.tsx); a page that names none has none,
  // which Google reads as self-canonical. Guarded by
  // app/__tests__/root-canonical.test.ts.
  icons: {
    icon: "/favicon.ico",
    shortcut: "/favicon.ico",
    apple: "/apple-touch-icon.png",
  },
  manifest: "/manifest.json",
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#F8F7F4" },  // Subtle warm white
    { media: "(prefers-color-scheme: dark)", color: "#0C0C0C" },   // Terminal black
  ],
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
  userScalable: true,
};

// Critical CSS is imported from a TypeScript module
// This allows the CSS to be bundled properly in production

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {

  const inlineLoadScript = `
    if (typeof document !== "undefined") {
      document.documentElement.classList.add('loaded');
    }
  `.replace(/\s+/g, " ");

  return (
    <html lang="en-AU" className={`${fontMono.variable} ${fontSerif.variable}`} suppressHydrationWarning>
      <head>
        {/* Discord Activity (config/discord-activity.mjs). Discord's proxy follows
            the server redirect, so the address is still "/" when the Activity
            hydrates. This moves it to the page the server rendered. On a
            discordsays.com host it first removes the whitespace text the proxy
            wraps its own head script in, which React 19 rejects during hydration.
            It must stay a static inline script in the head: the proxy nonces inline
            scripts, so one created at runtime is blocked, and the RSC payload is
            pushed from the body, after this runs. */}
        {/* Discord's proxy adds its own script before this one; the content is static, so the attribute warning hides nothing real. */}
        <script
          suppressHydrationWarning
          dangerouslySetInnerHTML={{ __html: discordActivityHeadScript() }}
        />
        {/* The UI uplift (config/ui-variant.mjs): copies the shorted-ui cookie onto
            <html data-ui="uplift"> before the first paint, so the shared ISR HTML
            renders in either look. Static and inline for the same reasons as the
            Discord script, and second to it. The attribute is added before
            hydration, hence the warning suppression on <html>. */}
        <script
          suppressHydrationWarning
          dangerouslySetInnerHTML={{ __html: uiVariantHeadScript() }}
        />
        <FlaggrAnalytics />
        {/* Inline critical CSS to prevent render-blocking */}
        <style dangerouslySetInnerHTML={{ __html: criticalCSS + upliftFontVariables }} />
        {/* Pre-paint session sniff: mark html.anon when no next-auth cookie is
            present so critical CSS can reserve space for client-gated
            signed-out UI (login banner) without layout shift. Synchronous and
            tiny by design — must run before first paint. */}
        <script
          dangerouslySetInnerHTML={{
            __html:
              'try{/(?:^|; ?)(?:__Secure-)?next-auth\\.session-token=/.test(document.cookie)||document.documentElement.classList.add("anon")}catch(e){}',
          }}
        />
        {/* Non-critical CSS will be loaded by Next.js automatically */}
        {/* No fonts.googleapis/gstatic preconnects: next/font self-hosts all
            fonts at build time, so those origins are never contacted. */}
        <link
          rel="alternate"
          type="application/rss+xml"
          title="Shorted Blog RSS Feed"
          href="/feed.xml"
        />
        {/* GCS images are served via /_next/image (same-origin), so the
            browser never opens a direct connection to storage.googleapis.com
            on first paint — a preconnect there is wasted (Lighthouse flag).
            Keep the near-free dns-prefetch as a hint for any direct fetch. */}
        {/* gtag.js is idle-deferred (DeferredGoogleAnalytics), so a first-paint
            preconnect would open a connection ~seconds before it's used —
            dns-prefetch alone is the right hint now. */}
        <link rel="dns-prefetch" href="https://storage.googleapis.com" />
        <link rel="dns-prefetch" href="https://www.googletagmanager.com" />
        {/* News-card image CDNs — improves LCP on /news + per-stock /news. */}
        <link rel="dns-prefetch" href="https://kalkinemedia.com" />
        <link rel="dns-prefetch" href="https://stockhead.com.au" />
        <link rel="dns-prefetch" href="https://www.fool.com.au" />
        <link rel="dns-prefetch" href="https://smallcaps.com.au" />
        {/* WebSite schema with Sitelinks Search Action — Google may render
            a search box directly in SERPs for shorted.com.au. The action
            target is the /search page (also added in this batch). */}
        <JsonLd data={{
          "@context": "https://schema.org",
          "@type": "WebSite",
          "@id": "https://shorted.com.au/#website",
          name: "Shorted",
          alternateName: "Shorted.com.au",
          url: "https://shorted.com.au",
          image: brandLogoImageObject,
          description:
            "Australia's ASX short-selling data platform — ASIC short positions, sentiment, and analysis.",
          inLanguage: "en-AU",
          publisher: {
            "@type": "Organization",
            "@id": "https://shorted.com.au/#organization",
            name: "Shorted",
            url: "https://shorted.com.au",
            logo: {
              "@type": "ImageObject",
              url: siteConfig.logo.url,
              width: siteConfig.logo.width,
              height: siteConfig.logo.height,
            },
          },
          potentialAction: {
            "@type": "SearchAction",
            target: {
              "@type": "EntryPoint",
              urlTemplate:
                "https://shorted.com.au/search?q={search_term_string}",
            },
            "query-input": "required name=search_term_string",
          },
        }} />
        {/* Mark HTML as loaded to prevent FOUC */}
        <script
          dangerouslySetInnerHTML={{
            __html: inlineLoadScript,
          }}
        />
      </head>
      <body className={cn("min-h-screen bg-background font-sans antialiased")}>
        {/* Holds the uplift's attribute on <html> through a client re-render. A
            wrapper, not a sibling, so <body> keeps today's children and every
            useId below them keeps today's value. */}
        <UiVariantAttribute>
        <NextAuthProvider>
          <ThemeProvider
            attribute="class"
            defaultTheme="system"
            enableSystem
            disableTransitionOnChange
          >
            <div className="relative z-10">
              {/* Keep a keyed fragment here. If a child suspends while its
                  client module loads, React can retry the group without
                  trying to hydrate this same div twice (React 418). */}
              <Fragment key="site-content">
                <EnvironmentBanner />
                <DevelopmentBanner />
                <PastDueBanner />
                <ConditionalHeader />
                {children}
                {/* Snapshot the year with the HTML so hydration does not depend on the visitor's clock. */}
                <ConditionalFooter copyrightYear={new Date().getFullYear()} />
                <ThemeSwitcher />
                <Toaster />
                <WebVitalsReporter />
                <ChatSidebar />
              </Fragment>
            </div>
          </ThemeProvider>
        </NextAuthProvider>
        </UiVariantAttribute>
        {process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID && (
          // Suspense: useSearchParams inside requires a boundary in a layout.
          <Suspense fallback={null}>
            <DeferredGoogleAnalytics
              gaId={process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID}
            />
          </Suspense>
        )}
        <CloudflareWebAnalytics />
        <CloudflareJsDetections />
      </body>
    </html>
  );
}
