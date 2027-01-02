import { useEffect, useRef, useState } from "react";

/**
 * A box's width and height, kept up to date, and whether the styles are the phone's. Nothing
 * until it has been measured.
 */
export function useSize<T extends HTMLElement>() {
  const box = useRef<T>(null);
  const [size, setSize] = useState({ width: 0, height: 0, phone: false });
  useEffect(() => {
    const element = box.current;
    if (!element) return;
    const observer = new ResizeObserver(() =>
      setSize((now) => {
        const { clientWidth: width, clientHeight: height } = element;
        // The window's width, as in explore.css: beside the card, a box on a desktop is as narrow as one.
        const phone = !window.matchMedia("(min-width: 700px)").matches;
        return now.width === width && now.height === height && now.phone === phone ? now : { width, height, phone };
      }),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [box, size] as const;
}
