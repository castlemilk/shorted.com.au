import Link from "next/link";
import type { ReactNode } from "react";
import {
  GitHubIcon,
  LinkedInIcon,
  XIcon,
  YouTubeIcon,
} from "~/@/components/ui/social-icons";
import { siteConfig } from "~/@/config/site";
import { MinePicture } from "./mine-picture";
import { SiteLink } from "./nav-link";
import { FOOTER_COLUMNS } from "./navigation";
import { Icon, Logo } from "./primitives";

const SHORTED_PROFILES: [label: string, href: string, icon: ReactNode][] = [
  [
    `Shorted on X (${siteConfig.twitterHandle})`,
    siteConfig.links.twitter,
    <XIcon key="x" className="h-4 w-4" />,
  ],
  [
    "Shorted on YouTube (@shorted-au)",
    siteConfig.links.youtube,
    <YouTubeIcon key="yt" className="h-4 w-4" />,
  ],
];

const { founder } = siteConfig;
const FOUNDER_PROFILES: [label: string, href: string, icon: ReactNode][] = [
  [
    `${founder.name} on LinkedIn`,
    founder.linkedin,
    <LinkedInIcon key="li" className="h-4 w-4" />,
  ],
  [
    `${founder.name} on X (${founder.twitterHandle})`,
    founder.twitter,
    <XIcon key="fx" className="h-4 w-4" />,
  ],
  [`${founder.name}'s blog`, founder.blog, <Icon key="blog" name="learn" size={16} />],
  [
    `${founder.name} on GitHub`,
    founder.github,
    <GitHubIcon key="gh" className="h-4 w-4" />,
  ],
];

function Profiles({
  label,
  profiles,
  feed,
}: {
  label: string;
  profiles: typeof SHORTED_PROFILES;
  feed?: boolean;
}) {
  return (
    <ul className="sh-footer-social" aria-label={label}>
      {profiles.map(([name, href, icon]) => (
        <li key={href}>
          <a href={href} aria-label={name} title={name} target="_blank" rel="noopener me">
            {icon}
          </a>
        </li>
      ))}
      {feed && (
        <li>
          <a href={siteConfig.links.rss} aria-label="RSS feed" title="RSS feed">
            <Icon name="rss" size={16} />
          </a>
        </li>
      )}
    </ul>
  );
}

/**
 * The footer: every link of the current one, on the sky of an open-cut mine. The words and
 * links are above the picture and nothing covers it.
 */
export function UpliftFooter({ copyrightYear }: { copyrightYear: number }) {
  const version = process.env.NEXT_PUBLIC_APP_VERSION ?? "dev";
  const build = [
    ["Build", process.env.NEXT_PUBLIC_BUILD_DATE],
    ["Commit", process.env.NEXT_PUBLIC_GIT_COMMIT],
    ["Branch", process.env.NEXT_PUBLIC_GIT_BRANCH],
    ["Environment", process.env.NEXT_PUBLIC_ENVIRONMENT],
  ]
    .filter(([, value]) => value)
    .map(([name, value]) => `${name}: ${value}`)
    .join("\n");

  return (
    <footer className="sh-footer sh-footer--pic sh-footer--mine">
      <div className="sh-footer-top">
        <div className="sh-footer-brand">
          <Link href="/" prefetch={false} aria-label="shorted home">
            <Logo size={32} />
          </Link>
          <p>
            Official ASIC short position data for ASX stocks, every trading day. ASIC publishes it
            four trading days after the trade.
          </p>
          <Profiles label="Shorted on the web" profiles={SHORTED_PROFILES} feed />
          <p>
            Built in {siteConfig.company.city} by{" "}
            <a href={founder.website} target="_blank" rel="noopener me" className="sh-footer-founder">
              {founder.name}
            </a>
            , {founder.jobTitle.toLowerCase()}.
          </p>
          <Profiles label={`${founder.name} on the web`} profiles={FOUNDER_PROFILES} />
        </div>
        <div className="sh-footer-cols">
          {FOOTER_COLUMNS.map((column) => (
            <nav key={column.title} className="sh-footer-col" aria-label={column.title}>
              <p className="sh-footer-title">{column.title}</p>
              <ul>
                {column.links.map((link) => (
                  <li key={link.href}>
                    <SiteLink link={link} />
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </div>
      </div>
      <div className="sh-footer-base">
        <span>
          Data from{" "}
          <a
            href="https://asic.gov.au/regulatory-resources/markets/short-selling/short-position-reports-table/"
            target="_blank"
            rel="noopener noreferrer"
          >
            ASIC
          </a>{" "}
          with a four trading day delay (T+4). Not financial advice.
        </span>
        <span className="sh-footer-base-links">
          <span className="sh-mono" title={build || "Build info not available"}>
            {version}
          </span>
          <span>
            © {copyrightYear} {siteConfig.name}
          </span>
        </span>
      </div>
      <MinePicture />
    </footer>
  );
}
