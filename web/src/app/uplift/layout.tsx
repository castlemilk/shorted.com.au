import type { ReactNode } from "react";
import localFont from "next/font/local";
import "~/styles/uplift/base.css";
import "~/styles/uplift/motion.css";
import { UpliftFooter } from "~/@/components/uplift/footer";
import { UpliftHeader } from "~/@/components/uplift/header";
import { UpliftLookProvider } from "~/@/components/uplift/look";
import { RouteProgress } from "~/@/components/uplift/route-progress";
import { MEMBER_HINT_SCRIPT } from "~/@/components/uplift/member-hint";
import { serializeJsonLd } from "~/@/lib/seo/json-ld";
import { UPLIFT_FLAG_KEY } from "~/@/lib/uplift/keys";

/**
 * The redesign's own shell (docs/web-ui-uplift.md). Every page under `app/uplift/` is the
 * uplift version of the page at the same path without the prefix. Nothing links here and the
 * address is not public: the middleware rewrites to it for a visitor who has the flag.
 *
 * The faces load from this layout, so a page that is not the uplift never fetches them.
 * IBM Plex Mono, for figures, is already on every page (app/layout.tsx).
 */
const text = localFont({
  src: "../../fonts/inter/Inter-Latin-Variable.woff2",
  weight: "100 900",
  variable: "--font-uplift-text",
  display: "swap",
});
const display = localFont({
  src: "../../fonts/space-grotesk/SpaceGrotesk-Latin-Variable.woff2",
  weight: "500 600",
  variable: "--font-uplift-display",
  display: "swap",
});

/** The search's headings and figures, on every page. It is asked for when the search opens. */
const wide = localFont({
  src: "../../fonts/archivo/Archivo-Latin-Wide-600.woff2",
  weight: "600",
  variable: "--font-uplift-wide",
  display: "swap",
  preload: false,
});

/** Lets Flaggr's analytics compare errors and web vitals between the two looks. */
const publishFlag = `window.__FLAGGR_FLAGS__=Object.assign(window.__FLAGGR_FLAGS__||{},${serializeJsonLd({ [UPLIFT_FLAG_KEY]: true })})`;

export default function UpliftLayout({ children }: { children: ReactNode }) {
  return (
    <div className={`sh-root ${text.variable} ${display.variable} ${wide.variable}`}>
      <script dangerouslySetInnerHTML={{ __html: `${publishFlag};${MEMBER_HINT_SCRIPT}` }} />
      <a href="#content" className="sh-skip">
        Skip to content
      </a>
      <RouteProgress />
      <UpliftHeader />
      <UpliftLookProvider>{children}</UpliftLookProvider>
      <UpliftFooter copyrightYear={new Date().getFullYear()} />
    </div>
  );
}
