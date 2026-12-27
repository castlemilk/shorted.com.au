import type { ReactNode } from "react";
import { Inter, Space_Grotesk } from "next/font/google";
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
const text = Inter({
  subsets: ["latin"],
  variable: "--font-uplift-text",
  display: "swap",
});
const display = Space_Grotesk({
  subsets: ["latin"],
  weight: ["500", "600"],
  variable: "--font-uplift-display",
  display: "swap",
});

/** Lets Flaggr's analytics compare errors and web vitals between the two looks. */
const publishFlag = `window.__FLAGGR_FLAGS__=Object.assign(window.__FLAGGR_FLAGS__||{},${serializeJsonLd({ [UPLIFT_FLAG_KEY]: true })})`;

export default function UpliftLayout({ children }: { children: ReactNode }) {
  return (
    <div className={`sh-root ${text.variable} ${display.variable}`}>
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
