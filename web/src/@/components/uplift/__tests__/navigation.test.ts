/**
 * The uplift's menus and footer must lead everywhere the current ones do. The current lists
 * are not exported, so they are read from source: a link added to either is one the uplift
 * is told about here.
 */
import { existsSync, readFileSync } from "fs";
import path from "path";
import { ICONS } from "../icons";
import { FOOTER_COLUMNS, MENUS, NAV_LINKS, type NavLink } from "../navigation";

const WEB = path.resolve(__dirname, "../../../../..");

/** `{ title: "…", href: "/…", requiresAuth: true }` entries of a component's own list. */
function linksIn(file: string) {
  const source = readFileSync(path.join(WEB, "src/@/components/ui", file), "utf8");
  return [...source.matchAll(/\{\s*title: "[^"]+",\s*href: "([^"]+)"([^}]*)\}/g)].map(
    ([, href, rest]) => ({ href: href!, requiresAuth: rest!.includes("requiresAuth: true") }),
  );
}

const header: NavLink[] = [...MENUS.flatMap(({ items, more }) => [...items, ...more]), ...NAV_LINKS];
const footer: NavLink[] = FOOTER_COLUMNS.flatMap(({ links }) => links);

describe.each([
  ["header", "site-header.tsx", header, 25],
  ["footer", "site-footer.tsx", footer, 40],
] as const)("the uplift %s", (_, file, uplift, atLeast) => {
  const current = linksIn(file);

  it("has every link of the current one", () => {
    // A reader that matched nothing would pass the comparison.
    expect(current.length).toBeGreaterThanOrEqual(atLeast);
    const hrefs = new Set(uplift.map(({ href }) => href));
    expect(current.map(({ href }) => href).filter((href) => !hrefs.has(href))).toEqual([]);
  });

  it("asks for a sign-in on the same links", () => {
    const locked = new Map(current.map(({ href, requiresAuth }) => [href, requiresAuth]));
    for (const { href, requiresAuth = false } of uplift) {
      if (locked.has(href)) expect([href, requiresAuth]).toEqual([href, locked.get(href)]);
    }
  });

  it("links each page once", () => {
    const hrefs = uplift.map(({ href }) => href);
    expect(hrefs.filter((href, index) => hrefs.indexOf(href) !== index)).toEqual([]);
  });
});

it("draws an icon and both pictures for every menu item", () => {
  for (const { icon, art } of MENUS.flatMap(({ items }) => items)) {
    expect(ICONS[icon]).toBeTruthy();
    for (const time of ["night", "dawn"]) {
      expect(existsSync(path.join(WEB, `public/assets/uplift/v1/menu/${art}-${time}.webp`))).toBe(true);
    }
  }
});
