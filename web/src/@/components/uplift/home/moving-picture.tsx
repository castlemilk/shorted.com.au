"use client";

import { useEffect, useRef, useState } from "react";
import { HOME_ART, hasClip, type HomePicture } from "~/@/lib/uplift/home-pictures";
import { useQuietMotion } from "../quiet-motion";

const WIDE = "(min-width: 700px)";

/**
 * A tile's picture, and over it, once the page has settled and the tile is in view, a silent clip
 * of the same place. The still stays underneath, so a clip that never comes loses nothing: none
 * is asked for with less motion, a data saver, a slow connection or a small memory.
 */
export function MovingPicture({
  name,
  first,
}: {
  name: HomePicture;
  /** At the top of the page: loaded at once, and the only one that moves on a phone. */
  first?: boolean;
}) {
  const frame = useRef<HTMLSpanElement>(null);
  const moving = useQuietMotion(frame, hasClip(name));
  const shape = useClipShape(hasClip(name), !!first);
  return (
    <span ref={frame} className={`sh-at-pic is-${name}`} aria-hidden>
      <picture>
        <source media={WIDE} srcSet={`${HOME_ART}/${name}.webp`} />
        {/* Cut to size and compressed by hand. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={`${HOME_ART}/${name}-900.webp`}
          alt=""
          loading={first ? "eager" : "lazy"}
          fetchPriority={first ? "high" : undefined}
          decoding="async"
        />
      </picture>
      {shape !== null && <Clip src={`${HOME_ART}/${name}${shape}.mp4`} moving={moving} />}
    </span>
  );
}

type Device = Navigator & { connection?: { effectiveType?: string }; deviceMemory?: number };
const SMALL_MEMORY_GB = 2;
const weak = () => {
  const { connection, deviceMemory } = navigator as Device;
  return /2g|3g/.test(connection?.effectiveType ?? "") || (deviceMemory ?? 8) <= SMALL_MEMORY_GB;
};

/**
 * Which file of the clip this screen takes, or null for none. Known only after the page and its
 * pictures, which a clip must not hold back.
 */
function useClipShape(exists: boolean, first: boolean): "" | "-800" | null {
  const [shape, setShape] = useState<"" | "-800" | null>(null);
  useEffect(() => {
    const wide = window.matchMedia(WIDE).matches;
    if (!exists || (!wide && !first) || weak()) return;
    let timer = 0;
    const later = () => {
      timer = window.setTimeout(() => setShape(wide ? "" : "-800"), 600);
    };
    if (document.readyState === "complete") later();
    else window.addEventListener("load", later, { once: true });
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("load", later);
    };
  }, [exists, first]);
  return shape;
}

function Clip({ src, moving }: { src: string; moving: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    if (!moving) {
      video.pause();
      return;
    }
    // React sets `muted` late, and a clip with sound may not start by itself.
    video.muted = true;
    if (!video.src) video.src = src;
    // Refused by a battery saver, for one: the still stays.
    video.play().catch(() => undefined);
  }, [moving, src]);
  return (
    <video
      ref={ref}
      className={playing ? "is-on" : undefined}
      muted
      loop
      playsInline
      preload="none"
      tabIndex={-1}
      onPlaying={() => setPlaying(true)}
    />
  );
}
