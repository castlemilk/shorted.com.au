import Link from "next/link";
import { SideLinks } from "./article";

const PAGES = [
  { href: "/terms", label: "Terms of service" },
  { href: "/privacy", label: "Privacy policy" },
  { href: "/disclaimer", label: "Disclaimer" },
  { href: "/methodology", label: "Methodology" },
] as const;

/** The other legal pages, beside this one. */
export function LegalLinks({ page }: { page: (typeof PAGES)[number]["href"] }) {
  return (
    <SideLinks title="Related">
      {PAGES.filter(({ href }) => href !== page).map(({ href, label }) => (
        <li key={href}>
          <Link href={href} prefetch={false}>
            {label}
          </Link>
        </li>
      ))}
    </SideLinks>
  );
}

/** Whose terms they are, as the current pages end. */
export function LegalOwner() {
  return (
    <p className="sh-rd-note">
      © {new Date().getFullYear()} Gamma Systems Pty Ltd. All rights reserved.
    </p>
  );
}
