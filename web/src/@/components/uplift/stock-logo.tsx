"use client";

import { useEffect, useRef, useState } from "react";
import { normalizedLogoUrl, rawLogoUrl } from "~/@/lib/logo";

/**
 * A company's logo on a light tile, so a dark mark still reads on a dark page. Tries the
 * normalised file, then the raw one, then shows the code, as `CompanyLogo` does.
 */
export function StockLogo({ code, size = 20 }: { code: string; size?: number }) {
  const [step, setStep] = useState(0);
  const image = useRef<HTMLImageElement>(null);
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
    <span className="sh-slogo" style={style}>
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
        onError={() => setStep((s) => s + 1)}
      />
    </span>
  );
}
