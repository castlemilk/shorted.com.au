import { useEffect, useState, type RefObject } from "react";

/**
 * True while decoration may move: the element is on screen, the tab is open, and the
 * visitor has asked for neither less motion nor less data. The still underneath is always
 * the finished picture, so `false` loses nothing.
 */
export function useQuietMotion(ref: RefObject<HTMLElement | null>, enabled = true): boolean {
  const [moving, setMoving] = useState(false);
  useEffect(() => {
    const element = ref.current;
    if (!enabled || !element || typeof IntersectionObserver === "undefined") return;
    const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
    if (connection?.saveData) return;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)");
    let onScreen = false;
    const update = () => setMoving(onScreen && !document.hidden && !calm.matches);
    const observer = new IntersectionObserver(
      (entries) => {
        onScreen = entries.at(-1)?.isIntersecting ?? false;
        update();
      },
      { rootMargin: "60px" },
    );
    observer.observe(element);
    document.addEventListener("visibilitychange", update);
    calm.addEventListener("change", update);
    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", update);
      calm.removeEventListener("change", update);
      setMoving(false);
    };
  }, [ref, enabled]);
  return moving;
}
