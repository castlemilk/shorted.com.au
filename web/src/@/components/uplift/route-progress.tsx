"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

const GOING = "sh:going";
/** By then the page has come, or the browser has said why not. */
const GIVE_UP_MS = 30_000;

/** `router.push` that shows the line below while the page loads. */
export function useGo(): (href: string) => void {
  const router = useRouter();
  return useCallback(
    (href) => {
      window.dispatchEvent(new Event(GOING));
      router.push(href);
    },
    [router],
  );
}

/** The page a click asks for, when it is another page of this site opened in this tab. */
export function pageAsked(event: MouseEvent): string | null {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return null;
  const target = event.target instanceof Element ? event.target : null;
  const link = target?.closest("a");
  // A button inside a row's link has its own work.
  if (!link?.href || target?.closest("button")) return null;
  if ((link.target && link.target !== "_self") || link.hasAttribute("download")) return null;
  // Opens something on this page: the search, a row, a tile's card.
  if (link.hasAttribute("aria-haspopup") || link.hasAttribute("aria-expanded")) return null;
  const url = new URL(link.href);
  if (url.origin !== location.origin || /^\/api\/|\.\w+$/.test(url.pathname)) return null;
  const same = url.pathname === location.pathname && url.search === location.search;
  return same ? null : url.pathname + url.search;
}

/**
 * A line across the top of the screen from the press on a link until its page is there. Without
 * it a page that takes a few seconds looks like a press that did nothing. A quick page never
 * shows it: the style waits a moment first.
 */
function Line() {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const [going, setGoing] = useState(false);
  useEffect(() => setGoing(false), [pathname, search]);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stop = () => {
      clearTimeout(timer);
      setGoing(false);
    };
    const start = () => {
      clearTimeout(timer);
      timer = setTimeout(stop, GIVE_UP_MS);
      setGoing(true);
    };
    const onClick = (event: MouseEvent) => {
      if (pageAsked(event)) start();
    };
    // Before the link's own handler, which may stop the event on its way up.
    document.addEventListener("click", onClick, true);
    window.addEventListener(GOING, start);
    window.addEventListener("pageshow", stop);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("click", onClick, true);
      window.removeEventListener(GOING, start);
      window.removeEventListener("pageshow", stop);
    };
  }, []);
  return going ? <div className="sh-going" role="progressbar" aria-label="Loading the page" /> : null;
}

/** The address's query is only known in the browser, so the server leaves this out. */
export const RouteProgress = () => (
  <Suspense fallback={null}>
    <Line />
  </Suspense>
);
