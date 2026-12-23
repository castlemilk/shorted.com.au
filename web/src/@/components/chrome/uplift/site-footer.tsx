"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { BookOpen, GitCommitHorizontal, Lock, Rss } from "lucide-react";
import { useSession } from "next-auth/react";

import { siteConfig } from "~/@/config/site";
import { Logo } from "~/@/components/ui/logo";
import { GitHubIcon, LinkedInIcon, XIcon, YouTubeIcon } from "~/@/components/ui/social-icons";
import { cn } from "~/@/lib/utils";
import { footerColumns, type SiteNavItem } from "./site-nav-data";
import { useLockedClick } from "./site-nav-menu";

const focusRing =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";

const ASIC_SOURCE = "https://asic.gov.au/regulatory-resources/markets/short-selling/short-position-reports-table/";

function FooterLink({ link, locked }: { link: SiteNavItem; locked: boolean }) {
  const onLockedClick = useLockedClick();
  // A locked link keeps its real href and sends a plain click to sign in. It
  // is nofollow too: signed out, /dashboards, /portfolio and /chat redirect to
  // the noindexed /signin, and the footer is on every page. The footer renders
  // on the server with no session, so every server render is the signed-out one.
  return (
    <li>
      <Link
        href={link.href}
        prefetch={false}
        rel={locked ? "nofollow" : undefined}
        title={locked ? "Sign in to access" : undefined}
        onClick={(e) => onLockedClick(e, link.href, locked)}
        className={cn(
          "inline-flex items-center gap-1.5 rounded-sm text-[13px] leading-[1.4] text-muted-foreground transition-colors duration-fast ease-out hover:text-primary focus-visible:text-primary",
          focusRing,
        )}
      >
        {link.title}
        {locked ? <Lock className="h-2.5 w-2.5" aria-hidden="true" /> : null}
      </Link>
    </li>
  );
}

/**
 * A 32px square icon link with the label in `aria-label` and `title`.
 * `external` opens a new tab with rel="noopener me", which names the profile
 * as this site's own (IndieAuth, Mastodon verification).
 */
function SocialLink({
  href,
  label,
  icon,
  external = true,
}: {
  href: string;
  label: string;
  icon: ReactNode;
  external?: boolean;
}) {
  return (
    <li>
      <a
        href={href}
        aria-label={label}
        title={label}
        target={external ? "_blank" : undefined}
        rel={external ? "noopener me" : undefined}
        className={cn(
          "inline-flex h-8 w-8 items-center justify-center rounded-md border border-border bg-card/60 text-muted-foreground transition-colors duration-fast ease-out hover:border-primary hover:bg-primary-soft hover:text-foreground",
          focusRing,
        )}
      >
        {icon}
      </a>
    </li>
  );
}

/**
 * The site footer. Always dark (the `dark` class scopes the dark tokens to
 * it), whatever the page's theme. Its columns carry every destination the
 * header and footer link, so each keeps a crawlable sitewide link.
 */
const SiteFooter = ({ copyrightYear }: { copyrightYear: number }) => {
  const { data: session } = useSession();
  const version = process.env.NEXT_PUBLIC_APP_VERSION ?? "dev";
  const buildTitle =
    [
      process.env.NEXT_PUBLIC_BUILD_DATE ? `Build: ${process.env.NEXT_PUBLIC_BUILD_DATE}` : null,
      process.env.NEXT_PUBLIC_GIT_COMMIT ? `Commit: ${process.env.NEXT_PUBLIC_GIT_COMMIT}` : null,
      process.env.NEXT_PUBLIC_GIT_BRANCH ? `Branch: ${process.env.NEXT_PUBLIC_GIT_BRANCH}` : null,
      process.env.NEXT_PUBLIC_ENVIRONMENT ? `Environment: ${process.env.NEXT_PUBLIC_ENVIRONMENT}` : null,
    ]
      .filter(Boolean)
      .join("\n") || "Build info not available";

  return (
    <footer className="dark relative z-10 border-t border-border bg-background font-sans text-foreground">
      <div className="mx-auto grid w-full max-w-[1280px] gap-10 px-6 pb-8 pt-11 lg:grid-cols-[minmax(240px,1fr)_2.6fr]">
        <div>
          <Link href="/" prefetch={false} aria-label="shorted home" className={cn("inline-flex rounded-md", focusRing)}>
            <Logo size={32} />
          </Link>
          <p className="mt-3 max-w-[300px] text-[13px] leading-normal text-muted-foreground">
            Short positions on the ASX, every trading day. Data from ASIC, published four business days after the
            trade.
          </p>
          <ul className="mt-4 flex items-center gap-1.5" aria-label="shorted on the web">
            <SocialLink
              href={siteConfig.links.twitter}
              label={`shorted on X (${siteConfig.twitterHandle})`}
              icon={<XIcon className="h-4 w-4" />}
            />
            <SocialLink
              href={siteConfig.links.youtube}
              label="shorted on YouTube (@shorted-au)"
              icon={<YouTubeIcon className="h-4 w-4" />}
            />
            <SocialLink
              href={siteConfig.links.rss}
              label="RSS feed"
              icon={<Rss className="h-4 w-4" aria-hidden="true" />}
              external={false}
            />
          </ul>
        </div>

        <nav aria-label="Footer" className="grid grid-cols-2 gap-x-6 gap-y-8 sm:grid-cols-3 xl:grid-cols-5">
          {footerColumns().map((column) => (
            <div key={column.title}>
              <p className="mb-2.5 font-mono text-kicker uppercase text-foreground">{column.title}</p>
              <ul className="flex flex-col gap-1.5">
                {column.links.map((link) => (
                  <FooterLink key={link.href + link.title} link={link} locked={!!link.requiresAuth && !session} />
                ))}
              </ul>
            </div>
          ))}
        </nav>
      </div>

      <div className="mx-auto flex w-full max-w-[1280px] flex-wrap items-center justify-between gap-x-6 gap-y-3 border-t border-border px-6 pb-[18px] pt-3.5 text-xs text-muted-foreground">
        <span className="whitespace-nowrap">&copy; {copyrightYear} shorted.com.au</span>

        <div className="flex flex-wrap items-center gap-3">
          <span>
            Built in {siteConfig.company.city} by{" "}
            <a
              href={siteConfig.founder.website}
              target="_blank"
              rel="noopener me"
              className={cn("rounded-sm text-foreground underline underline-offset-4 hover:text-primary", focusRing)}
            >
              {siteConfig.founder.name}
            </a>
            , {siteConfig.founder.jobTitle.toLowerCase()}.
          </span>
          <ul className="flex items-center gap-1.5" aria-label={`${siteConfig.founder.name} on the web`}>
            <SocialLink
              href={siteConfig.founder.linkedin}
              label={`${siteConfig.founder.name} on LinkedIn`}
              icon={<LinkedInIcon className="h-3.5 w-3.5" />}
            />
            <SocialLink
              href={siteConfig.founder.twitter}
              label={`${siteConfig.founder.name} on X (${siteConfig.founder.twitterHandle})`}
              icon={<XIcon className="h-3.5 w-3.5" />}
            />
            <SocialLink
              href={siteConfig.founder.blog}
              label={`${siteConfig.founder.name}'s blog`}
              icon={<BookOpen className="h-3.5 w-3.5" aria-hidden="true" />}
            />
            <SocialLink
              href={siteConfig.founder.github}
              label={`${siteConfig.founder.name} on GitHub`}
              icon={<GitHubIcon className="h-3.5 w-3.5" />}
            />
          </ul>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <span>
            Not financial advice. Short interest is reported, not real-time. Source:{" "}
            <a
              href={ASIC_SOURCE}
              target="_blank"
              rel="noopener noreferrer"
              className={cn("rounded-sm underline underline-offset-2 hover:text-foreground", focusRing)}
            >
              ASIC
            </a>
            .
          </span>
          <span title={buildTitle} className="inline-flex cursor-help items-center gap-1 font-mono tabular-nums">
            <GitCommitHorizontal className="h-3 w-3" aria-hidden="true" />
            {version}
          </span>
        </div>
      </div>
    </footer>
  );
};

export default SiteFooter;
