"use client";

import { useEffect, useRef, useState } from "react";

/**
 * The client leaf of `StockLogo`: the company's logo on a light tile, which
 * removes itself when the image fails, so the initials drawn behind it by the
 * server show through instead of a broken-image glyph.
 *
 * A plain <img>: a logo is 16 to 40px and the source files are small, so the
 * image optimiser would cost more than it saves. An image that failed before
 * React attached `onError` (it can, on a fast server render) is caught by the
 * effect, which checks whether the browser finished it without any pixels.
 */
export function StockLogoImg({ src, size, alt = "" }: { src: string; size: number; alt?: string }) {
  const [failed, setFailed] = useState(false);
  const ref = useRef<HTMLImageElement>(null);

  useEffect(() => {
    const img = ref.current;
    if (img && img.complete && img.naturalWidth === 0) setFailed(true);
  }, [src]);

  if (failed) return null;
  return (
    <span className="absolute inset-0 flex items-center justify-center bg-[hsl(var(--returns-paper))] shadow-[inset_0_0_0_1px_hsl(var(--returns-ink)/0.08)]">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        ref={ref}
        src={src}
        alt={alt}
        width={size}
        height={size}
        loading="lazy"
        decoding="async"
        onError={() => setFailed(true)}
        className="block h-[86%] w-[86%] object-contain"
      />
    </span>
  );
}
