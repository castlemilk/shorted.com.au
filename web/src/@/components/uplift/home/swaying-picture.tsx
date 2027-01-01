"use client";

import { useEffect, useRef, useState } from "react";
import type { FeaturedItem } from "~/@/components/news/masthead/featured";
import { cx } from "../format";
import { useQuietMotion } from "../quiet-motion";

/**
 * A picture as wide as the page, and the piece of it that hangs, which sways a little while it
 * is in view. Cut to size and compressed by hand: the optimizer would shift the picture's edges
 * off the ground it stands on.
 */
export function SwayingPicture({ art, artSmall, sway }: Pick<NonNullable<FeaturedItem["wide"]>, "art" | "artSmall" | "sway">) {
  const picture = useRef<HTMLImageElement>(null);
  const piece = useRef<HTMLImageElement>(null);
  const moving = useQuietMotion(piece);
  // The piece is the smaller file, and would hang alone until the picture came.
  const [waiting, setWaiting] = useState(false);
  useEffect(() => setWaiting(!picture.current?.complete), []);
  return (
    <div className="sh-wm-art" aria-hidden>
      <picture>
        <source media="(max-width: 699px)" srcSet={artSmall} />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          ref={picture}
          src={art}
          alt=""
          width={1672}
          height={941}
          loading="lazy"
          decoding="sync"
          onLoad={() => setWaiting(false)}
        />
      </picture>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        ref={piece}
        src={sway}
        alt=""
        width={230}
        height={220}
        loading="lazy"
        decoding="sync"
        className={cx("sh-wm-sway", moving && "is-moving", waiting && "is-waiting")}
      />
    </div>
  );
}
