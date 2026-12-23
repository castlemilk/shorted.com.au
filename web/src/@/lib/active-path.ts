/**
 * Whether the open page is `href` or sits inside it. "/" matches the home page
 * only: every path starts with "/", so a prefix test would light Home on every
 * page. A section stays lit on its own sub-pages ("/ownership/map") but not on
 * a sibling that merely shares the prefix ("/ownershipx").
 */
export function isActivePath(pathname: string, href: string): boolean {
  // An empty href is no destination at all. Every path starts with "", so the
  // prefix test below would light the item on every page.
  if (!href) return false;
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}
