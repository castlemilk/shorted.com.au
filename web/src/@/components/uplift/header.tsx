"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { ModeToggle } from "~/@/components/ui/mode-toggle";
import { UserAuthNav } from "~/@/components/ui/user-auth-nav";
import { useFlag } from "~/@/hooks/use-flag";
import { useFocusClearance } from "~/@/hooks/use-focus-clearance";
import { isActivePath } from "~/@/lib/active-path";
import { UPLIFT_ASSETS } from "./assets";
import { rememberMember } from "./member-hint";
import { cx } from "./format";
import { SiteLink } from "./nav-link";
import { MEMBER_LINKS, MENUS, NAV_LINKS, type Menu, type MenuArt } from "./navigation";
import { Button, ButtonLink, Icon, IconTile, Logo } from "./primitives";
import { SearchButton } from "./search/search-button";
import { SearchDialog } from "./search/search-dialog";
import { useUpliftPathname } from "./use-uplift-pathname";

type MenuId = Menu["id"];

/**
 * The floating header: two menus that open a panel, the plain links, search and the account.
 *
 * The panels are in the page from the start, hidden, so a crawler and a visitor without
 * JavaScript find every link; their pictures are lazy and are fetched when a panel opens.
 * A menu opens on hover with a mouse and on click with anything; Escape, a click outside and
 * leaving with the keyboard close it.
 */
export function UpliftHeader() {
  const pathname = useUpliftPathname();
  const { data: session, status } = useSession();
  const [open, setOpen] = useState<MenuId | null>(null);
  const [mobile, setMobile] = useState(false);
  const ref = useRef<HTMLElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const openedByHover = useRef(false);
  useFocusClearance(ref, 0);

  useEffect(() => {
    setOpen(null);
    setMobile(false);
  }, [pathname]);

  useEffect(() => {
    if (!open && !mobile) return;
    const close = () => {
      setOpen(null);
      setMobile(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      // Focus must not stay on a link that is about to be hidden.
      const trigger = ref.current?.querySelector<HTMLElement>('[aria-expanded="true"]');
      close();
      if (ref.current?.contains(document.activeElement)) trigger?.focus();
    };
    const onPress = (event: PointerEvent) => {
      if (!ref.current?.contains(event.target as Node)) close();
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPress);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPress);
    };
  }, [open, mobile]);
  useEffect(() => () => clearTimeout(timer.current), []);
  // `html.anon` is a guess made before the session is known (app/layout.tsx), and it holds room
  // for the sign-in banner. A member has no banner, so the room goes once we know.
  useEffect(() => {
    if (status === "loading") return;
    if (status === "authenticated") document.documentElement.classList.remove("anon");
    rememberMember(status === "authenticated");
  }, [status]);

  const hover = (id: MenuId) => {
    if (mobile) return;
    clearTimeout(timer.current);
    openedByHover.current = open !== id;
    setOpen(id);
  };
  const leave = () => {
    if (mobile) return;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setOpen(null), 160);
  };
  const press = (id: MenuId) => {
    clearTimeout(timer.current);
    // The hover that comes with a mouse click has just opened it: keep it.
    const keep = open === id && openedByHover.current;
    openedByHover.current = false;
    setOpen(open === id && !keep ? null : id);
  };

  // The API reference has a search of its own, on the same keys.
  const searchable = !pathname.startsWith("/docs/api");

  return (
    <>
      <header ref={ref} className="sh-header">
        <div className="sh-header-inner">
          <Link href="/" prefetch={false} className="sh-header-brand" aria-label="shorted home">
            <Logo size={26} />
          </Link>
          <nav id="sh-nav" className={cx("sh-nav", mobile && "is-open")} aria-label="Main">
            {MENUS.map((menu) => {
              const active = [...menu.items, ...menu.more].some(({ href }) =>
                isActivePath(pathname, href),
              );
              const isOpen = open === menu.id;
              return (
                <div
                  key={menu.id}
                  className="sh-nav-group"
                  onPointerEnter={(e) => e.pointerType === "mouse" && hover(menu.id)}
                  onPointerLeave={(e) => e.pointerType === "mouse" && leave()}
                  onBlur={(e) => {
                    if (!mobile && e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) {
                      setOpen((id) => (id === menu.id ? null : id));
                    }
                  }}
                >
                  <button
                    type="button"
                    className={cx(
                      "sh-nav-link sh-nav-trigger",
                      active && "is-active",
                      isOpen && "is-open",
                    )}
                    aria-expanded={isOpen}
                    aria-controls={`sh-menu-${menu.id}`}
                    onClick={() => press(menu.id)}
                  >
                    {menu.label}
                    <Icon name="chevron-down" size={16} className="sh-nav-caret" />
                  </button>
                  <MenuPanel menu={menu} open={isOpen} pathname={pathname} />
                </div>
              );
            })}
            {NAV_LINKS.map((link) => {
              const active = isActivePath(pathname, link.href);
              return (
                <SiteLink
                  key={link.href}
                  link={link}
                  className={cx("sh-nav-link", active && "is-active")}
                  aria-current={active ? "page" : undefined}
                />
              );
            })}
            {status !== "authenticated" && (
              <Link href="/signin" prefetch={false} className="sh-nav-link sh-nav-signin">
                Sign in
              </Link>
            )}
          </nav>
          <div className="sh-header-tools">
            {searchable && (
              <HeaderSearch home={pathname === "/"} />
            )}
            <ModeToggle />
            {session ? (
              <UserAuthNav
                links={MEMBER_LINKS}
                billing
                // One menu at a time: its button is in the header, so a press on it is not outside.
                onOpenChange={(shown) => {
                  if (!shown) return;
                  setOpen(null);
                  setMobile(false);
                }}
              />
            ) : (
              // Held blank until the session is known, unless the page has already guessed that
              // there is none (`html.anon`, app/layout.tsx; `member-hint.ts` corrects it).
              <div className="sh-header-guest" data-pending={status === "loading" || undefined}>
                <ButtonLink href="/signin" variant="ghost" className="sh-header-signin">
                  Sign in
                </ButtonLink>
                <Link href="/pricing" prefetch={false} className="sh-header-cta">
                  <span>
                    <span className="sh-cta-get">Get </span>Premium
                  </span>
                  <Icon name="arrow-up-right" size={16} />
                </Link>
              </div>
            )}
            <Button
              variant="ghost"
              className="sh-nav-toggle"
              icon={mobile ? "close" : "menu"}
              aria-label={mobile ? "Close menu" : "Open menu"}
              aria-expanded={mobile}
              aria-controls="sh-nav"
              onClick={() => {
                setOpen(null);
                setMobile(!mobile);
              }}
            />
          </div>
        </div>
      </header>
      {searchable && <SearchDialog />}
    </>
  );
}

/**
 * The home page has its own way in, twice the size. There this one is a small round button, and
 * only while the big one is out of view.
 */
function HeaderSearch({ home }: { home: boolean }) {
  const [past, setPast] = useState(false);
  useEffect(() => {
    const big = home ? document.querySelector(".sh-top-search") : null;
    if (!big || typeof IntersectionObserver === "undefined") {
      // Without the big one, this is the only one.
      setPast(home);
      return;
    }
    // The header lies over the top of the page.
    const observer = new IntersectionObserver(
      (entries) => setPast(!entries.at(-1)!.isIntersecting),
      { rootMargin: "-68px 0px 0px" },
    );
    observer.observe(big);
    return () => observer.disconnect();
  }, [home]);
  return (
    <div className={cx("sh-header-search", home && "is-home", home && past && "is-past")}>
      <SearchButton />
    </div>
  );
}

function MenuPanel({ menu, open, pathname }: { menu: Menu; open: boolean; pathname: string }) {
  const [at, setAt] = useState<number | null>(null);
  const item = at === null ? undefined : menu.items[at];
  // Asked when the panel opens: the link is nowhere else, so no page view costs a request.
  const more = useFlag("politician-interests", { until: true, ask: open })
    ? menu.more
    : menu.more.filter(({ href }) => href !== "/politicians");
  return (
    <div
      id={`sh-menu-${menu.id}`}
      className={cx("sh-menu", menu.items.length > 6 && "sh-menu--wide")}
      hidden={!open}
      onPointerLeave={() => setAt(null)}
    >
      <div className="sh-menu-list">
        <ul className="sh-menu-items">
          {menu.items.map((link, index) => {
            const active = isActivePath(pathname, link.href);
            return (
              <li key={link.href}>
                <SiteLink
                  link={link}
                  className={cx("sh-menu-item", active && "is-active")}
                  aria-current={active ? "page" : undefined}
                  onPointerEnter={() => setAt(index)}
                  onFocus={() => setAt(index)}
                >
                  <IconTile name={link.icon} size="sm" />
                  <span className="sh-menu-text">
                    <span className="sh-menu-title">
                      {link.label}
                      {link.requiresAuth && <SignedInMark />}
                    </span>
                    <span className="sh-menu-desc">{link.desc}</span>
                  </span>
                </SiteLink>
              </li>
            );
          })}
        </ul>
        <div className="sh-menu-more">
          {more.map((link) => (
            <SiteLink key={link.href} link={link} />
          ))}
        </div>
      </div>
      <div className="sh-menu-art sh-menu-art--day" aria-hidden>
        <MenuPictures art={item?.art ?? menu.art} />
        <span className="sh-menu-cap">{item?.caption ?? menu.caption}</span>
      </div>
    </div>
  );
}

function SignedInMark() {
  const { data: session } = useSession();
  if (session) return null;
  return (
    <span className="sh-menu-lock">
      <Icon name="lock" size={12} />
    </span>
  );
}

/** The picture of the item that is read, over those seen before it: they fill the card meanwhile. */
function MenuPictures({ art }: { art: MenuArt }) {
  const [pile, setPile] = useState<MenuArt[]>([art]);
  if (pile.at(-1) !== art) setPile([...pile.filter((other) => other !== art), art]);
  return (
    <span className="sh-menu-pile">
      {[...pile].sort().map((one) => (
        <MenuPicture key={one} art={one} place={pile.indexOf(one)} />
      ))}
    </span>
  );
}

/** Night on a dark page, dawn on a light one. CSS shows one; a lazy hidden image never loads. */
function MenuPicture({ art, place }: { art: MenuArt; place: number }) {
  return (["night", "dawn"] as const).map((time) => (
    // Already cut to this card's size and compressed.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      key={`${art}-${time}`}
      className={`sh-art-${time}`}
      style={{ zIndex: place }}
      src={`${UPLIFT_ASSETS}/menu/${art}-${time}.webp`}
      alt=""
      width={640}
      height={744}
      loading="lazy"
      decoding="async"
    />
  ));
}
