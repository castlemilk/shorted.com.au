"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useMountedLater } from "~/@/hooks/use-mounted-later";
import { cx } from "./format";
import { normalizedLogoUrl, rawLogoUrl } from "~/@/lib/logo";

const useBrowserLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

/**
 * A company's logo on a light tile, so a dark mark still reads on a dark page. Tries the
 * normalised file, then the raw one, then shows the code, as `CompanyLogo` does.
 */
export function StockLogo({ code, size = 20 }: { code: string; size?: number }) {
  const [step, setStep] = useState(0);
  const image = useRef<HTMLImageElement>(null);
  // On a dark page a light tile with nothing on it yet is a white square, so a tile drawn in the
  // browser waits for its logo. One that came with the page does not wait for React.
  const [waiting, setWaiting] = useState(useMountedLater());
  useBrowserLayoutEffect(() => {
    if (image.current?.complete && image.current.naturalWidth > 0) setWaiting(false);
  }, [step]);
  // In a page that came from the server, a file can fail before React is there to hear of it.
  useEffect(() => {
    if (image.current?.complete && image.current.naturalWidth === 0) setStep((s) => s + 1);
  }, [step]);
  const src = [normalizedLogoUrl(code), rawLogoUrl(code)][step];
  const style = { width: size, height: size, "--sh-slogo": `${size}px` } as React.CSSProperties;
  if (!src) {
    return (
      <span className="sh-slogo sh-slogo--none" style={style} aria-hidden>
        {code.slice(0, size >= 28 ? 3 : 2)}
      </span>
    );
  }
  return (
    <span className={cx("sh-slogo", waiting && "is-waiting")} style={style}>
      {/* The raw file can sit on any host, which next/image refuses (see CompanyLogo). */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        ref={image}
        src={src}
        alt=""
        width={size}
        height={size}
        loading="lazy"
        decoding="async"
        onLoad={() => setWaiting(false)}
        onError={() => setStep((s) => s + 1)}
      />
    </span>
  );
}
