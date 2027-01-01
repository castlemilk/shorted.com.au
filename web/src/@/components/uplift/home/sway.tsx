"use client";

import { useRef } from "react";
import { useQuietMotion } from "../quiet-motion";
import { cx } from "../format";

/** A piece of a picture that hangs, and sways a little while it is in view. */
export function Sway({ src }: { src: string }) {
  const piece = useRef<HTMLImageElement>(null);
  const moving = useQuietMotion(piece);
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      ref={piece}
      src={src}
      alt=""
      width={230}
      height={220}
      loading="lazy"
      decoding="async"
      className={cx("sh-wm-sway", moving && "is-moving")}
    />
  );
}
