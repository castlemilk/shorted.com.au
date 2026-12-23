"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ArrowRight, ChevronDown, Lock } from "lucide-react";

import { cn, isPlainLeftClick } from "~/@/lib/utils";
import {
  activeItemHref,
  signInHref,
  type SiteNavItem,
  type SiteNavMenu,
} from "./site-nav-data";

/**
 * The header's two disclosure menus (Products, Views).
 *
 * A menu is a button with aria-expanded and aria-controls, and a panel that is
 * ALWAYS in the server HTML: closed, it carries the `hidden` attribute, so its
 * links are crawlable and out of the accessibility tree until opened. It opens
 * on click and closes on Escape (focus goes back to its button), on a pointer
 * press outside the header, and on a route change. No hover-to-open: a pointer
 * that crosses the bar never throws a panel over the page.
 */

export type MenuId = SiteNavMenu["id"];

export function menuPanelId(id: MenuId): string {
  return `site-menu-${id}`;
}

export interface NavMenusState {
  openId: MenuId | null;
  toggle: (id: MenuId) => void;
  close: () => void;
  /** Register a menu's button, so Escape can hand focus back to it. */
  triggerRef: (id: MenuId) => (el: HTMLButtonElement | null) => void;
}

/**
 * Open state for the menus of one header. `rootRef` is the element a pointer
 * press must land outside of to close the open menu (the whole header: the
 * buttons live in the pill, the panels under it).
 */
export function useNavMenus(rootRef: React.RefObject<HTMLElement | null>): NavMenusState {
  const [openId, setOpenId] = React.useState<MenuId | null>(null);
  const triggers = React.useRef(new Map<MenuId, HTMLButtonElement>());
  const pathname = usePathname();

  // A route change closes the menu (the link that caused it was inside).
  React.useEffect(() => {
    setOpenId(null);
  }, [pathname]);

  React.useEffect(() => {
    if (!openId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      const trigger = triggers.current.get(openId);
      setOpenId(null);
      trigger?.focus();
    };
    const onPointer = (e: PointerEvent) => {
      const root = rootRef.current;
      if (root && e.target instanceof Node && root.contains(e.target)) return;
      setOpenId(null);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
    };
  }, [openId, rootRef]);

  const toggle = React.useCallback((id: MenuId) => setOpenId((cur) => (cur === id ? null : id)), []);
  const close = React.useCallback(() => setOpenId(null), []);
  const triggerRef = React.useCallback(
    (id: MenuId) => (el: HTMLButtonElement | null) => {
      if (el) triggers.current.set(id, el);
      else triggers.current.delete(id);
    },
    [],
  );

  return { openId, toggle, close, triggerRef };
}

/**
 * Sends a signed-out visitor's plain left click on a locked link to sign in.
 * The anchor keeps its real href: baking /signin?callbackUrl= into it leaked
 * sitewide link equity to the sign-in URL. Modified clicks (new tab, new
 * window) go to the real destination natively.
 */
export function useLockedClick() {
  const router = useRouter();
  return React.useCallback(
    (e: React.MouseEvent<HTMLAnchorElement>, href: string, locked: boolean) => {
      if (locked && isPlainLeftClick(e)) {
        e.preventDefault();
        router.push(signInHref(href));
      }
    },
    [router],
  );
}

/** The bar's link style: a 36px pill, muted at rest, ink when active with a coral dot. */
export const barLinkClass = (active: boolean) =>
  cn(
    "inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-sm font-medium transition-colors duration-fast ease-out",
    "hover:bg-foreground/[0.07] hover:text-foreground",
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
    active
      ? "text-foreground after:ml-0.5 after:size-[5px] after:rounded-full after:bg-primary after:content-['']"
      : "text-muted-foreground",
  );

export function NavMenuTrigger({
  menu,
  state,
  pathname,
}: {
  menu: SiteNavMenu;
  state: NavMenusState;
  pathname: string | null;
}) {
  const open = state.openId === menu.id;
  const active = activeItemHref(pathname, menu.items) !== null;
  return (
    <button
      ref={state.triggerRef(menu.id)}
      type="button"
      aria-expanded={open}
      aria-controls={menuPanelId(menu.id)}
      onClick={() => state.toggle(menu.id)}
      className={cn(barLinkClass(active), open && "bg-foreground/[0.07] text-foreground")}
    >
      {menu.label}
      <ChevronDown
        aria-hidden="true"
        className={cn(
          "h-4 w-4 transition-transform duration-base ease-out motion-reduce:transition-none",
          open ? "rotate-180 text-foreground" : "text-muted-foreground",
        )}
      />
    </button>
  );
}

/** A 32px icon tile, neutral at rest and coral under the pointer or focus. */
function ItemTile({ item }: { item: SiteNavItem }) {
  const Icon = item.icon;
  return (
    <span
      aria-hidden="true"
      className="inline-grid size-8 shrink-0 place-items-center rounded-[9px] bg-sunken text-foreground ring-1 ring-inset ring-border transition-colors duration-fast ease-out group-hover:bg-primary-soft group-hover:text-primary group-hover:ring-transparent group-focus-visible:bg-primary-soft group-focus-visible:text-primary group-focus-visible:ring-transparent"
    >
      {Icon ? <Icon className="h-4 w-4" /> : null}
    </span>
  );
}

export function NavMenuPanel({
  menu,
  state,
  pathname,
  signedIn,
}: {
  menu: SiteNavMenu;
  state: NavMenusState;
  pathname: string | null;
  /** Locked items render locked until the session says otherwise. */
  signedIn: boolean;
}) {
  const open = state.openId === menu.id;
  const activeHref = activeItemHref(pathname, menu.items);
  const onLockedClick = useLockedClick();
  const [focusIndex, setFocusIndex] = React.useState(-1);
  const shown = focusIndex >= 0 ? menu.items[focusIndex] : undefined;
  const ArtIcon = (shown ?? menu.items[0])?.icon;

  React.useEffect(() => {
    if (!open) setFocusIndex(-1);
  }, [open]);

  return (
    <div
      id={menuPanelId(menu.id)}
      role="region"
      aria-label={menu.label}
      hidden={!open}
      onMouseLeave={() => setFocusIndex(-1)}
      className={cn(
        "pointer-events-auto absolute left-0 top-[calc(100%+0.5rem)] z-10 gap-2 rounded-[24px] border border-border bg-card p-2 xl:left-[72px]",
        "shadow-[inset_0_1px_0_hsl(var(--highlight)),var(--shadow-pop)]",
        // `grid` only while open: a display utility beats the hidden attribute.
        open && "grid animate-in fade-in-0 slide-in-from-top-2 duration-200 motion-reduce:animate-none",
        menu.wide
          ? "w-[min(1000px,100%)] grid-cols-[minmax(0,1fr)_320px]"
          : "w-[min(780px,100%)] grid-cols-[minmax(0,1fr)_300px]",
      )}
    >
      <div className="flex min-w-0 flex-col p-2">
        <ul className={cn("grid gap-0.5", menu.wide && "grid-cols-2")}>
          {menu.items.map((item, i) => {
            const locked = !!item.requiresAuth && !signedIn;
            const active = !locked && item.href === activeHref;
            return (
              <li key={item.href + item.title}>
                <Link
                  href={item.href}
                  prefetch={false}
                  aria-current={active ? "page" : undefined}
                  title={locked ? "Sign in to access" : undefined}
                  onMouseEnter={() => setFocusIndex(i)}
                  onFocus={() => setFocusIndex(i)}
                  onClick={(e) => onLockedClick(e, item.href, locked)}
                  className="group grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3.5 rounded-[14px] px-3 py-2.5 text-foreground transition-colors duration-fast ease-out hover:bg-foreground/[0.06] focus-visible:bg-foreground/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <ItemTile item={item} />
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <span
                      className={cn(
                        "inline-flex items-center gap-1.5 text-sm font-semibold leading-5",
                        active && "text-primary",
                      )}
                    >
                      {item.title}
                      {locked ? <Lock className="h-3 w-3 text-muted-foreground" aria-hidden="true" /> : null}
                    </span>
                    {item.description ? (
                      <span className="text-[13px] leading-[18px] text-muted-foreground">{item.description}</span>
                    ) : null}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
        <Link
          href={menu.all.href}
          prefetch={false}
          className="mx-3 mb-1 mt-2.5 inline-flex items-center gap-1.5 self-start border-t border-border pt-3 text-sm font-medium text-foreground transition-colors duration-fast ease-out hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {menu.all.title}
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      </div>

      {/* The art card. There is no art yet, so it shows the item's own icon,
          large, on a soft tile, with its line under it. Decorative: the same
          words are the link beside it. */}
      <div
        aria-hidden="true"
        className="relative flex min-h-[300px] flex-col justify-between overflow-hidden rounded-[18px] border border-border bg-sunken p-5"
      >
        <span className="grid size-20 place-items-center rounded-2xl bg-primary-soft text-primary">
          {ArtIcon ? <ArtIcon className="h-10 w-10" /> : null}
        </span>
        <span className="flex flex-col gap-1">
          <span className="font-display text-h3">{shown?.title ?? menu.label}</span>
          <span className="text-sm text-muted-foreground">
            {shown?.description ?? menu.caption}
          </span>
        </span>
      </div>
    </div>
  );
}
