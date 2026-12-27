"use client";

import Link, { useLinkStatus } from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useFocusClearance } from "~/@/hooks/use-focus-clearance";
import { STOCK_TABS, stockTabHref } from "~/@/lib/stocks/stock-tabs";
import { isPlainLeftClick } from "~/@/lib/utils";
import { cx } from "../format";
import { openStockTab } from "./open-tab";
import { useUpliftPathname } from "../use-uplift-pathname";
import { Slot } from "~/@/components/uplift/slot";

/** The floating header and the air above it, as `.sh-stocktabs` docks under it. */
const HEADER = 72;
const useBrowserLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

/** Tells the bar that its link is loading. The status belongs to the link, so it is read here. */
function Pending({ onChange }: { onChange: (pending: boolean) => void }) {
  const { pending } = useLinkStatus();
  useEffect(() => {
    if (!pending) return;
    onChange(true);
    return () => onChange(false);
  }, [pending, onChange]);
  return pending ? <i className="sh-stocktab-wait" aria-hidden /> : null;
}

/**
 * The seven parts of a stock's page, as plain links on a bar that stays under the site header.
 * As in the current bar: a tab is fetched when the pointer, a finger or the keyboard reaches
 * it and never on sight, and a switch keeps the reader at the top of the new tab instead of
 * the top of the page.
 */
export function UpliftStockTabs({
  stockCode,
  children,
}: {
  stockCode: string;
  children: ReactNode;
}) {
  const active = openStockTab(useUpliftPathname());
  const router = useRouter();
  const bar = useRef<HTMLElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const dock = useRef<HTMLDivElement>(null);
  const warmed = useRef(new Set<string>());
  const clicked = useRef(false);
  const [waiting, setWaiting] = useState(false);

  useFocusClearance(bar, HEADER);

  // Keep the open tab in view on a phone, with the end of the tab before it showing.
  useEffect(() => {
    const row = list.current;
    const tab = row?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!row || !tab) return;
    const { offsetLeft: left, offsetWidth: size } = tab;
    if (left < row.scrollLeft || left + size > row.scrollLeft + row.clientWidth) {
      row.scrollTo({ left: tab === row.firstElementChild ? 0 : left - 16 });
    }
  }, [active]);

  useBrowserLayoutEffect(() => {
    if (!clicked.current || !dock.current) return;
    clicked.current = false;
    const top = dock.current.getBoundingClientRect().top + window.scrollY - HEADER;
    if (window.scrollY > top + 1) window.scrollTo({ top, left: window.scrollX });
  }, [active]);

  const warm = (href: string) => {
    if (warmed.current.has(href)) return;
    warmed.current.add(href);
    router.prefetch(href);
  };

  return (
    <>
      <div ref={dock} className="sh-stockdock" aria-hidden />
      <nav ref={bar} aria-label="Stock sections" className="sh-stocktabs">
        <div ref={list} className="sh-tabs">
          {STOCK_TABS.map((tab) => {
            const href = stockTabHref(stockCode, tab.id);
            const open = tab.id === active;
            const reach = open ? undefined : () => warm(href);
            return (
              <Link
                key={tab.id}
                href={href}
                prefetch={false}
                scroll={false}
                aria-current={open ? "page" : undefined}
                className={cx("sh-tab", open && "is-active")}
                onClick={(event) => {
                  if (!open && isPlainLeftClick(event)) clicked.current = true;
                }}
                onPointerEnter={reach}
                onTouchStart={reach}
                onFocus={reach}
              >
                {tab.label}
                <Pending onChange={setWaiting} />
              </Link>
            );
          })}
        </div>
      </nav>
      <div className={cx("sh-kept", waiting && "is-waiting")} aria-busy={waiting || undefined}>
        <Slot>{children}</Slot>
      </div>
    </>
  );
}
