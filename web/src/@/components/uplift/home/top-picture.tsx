"use client";

import { useEffect, useRef, useState } from "react";
import { useTheme } from "next-themes";
import { HOME_ART, type HomePicture } from "~/@/lib/uplift/home-pictures";
import { useQuietMotion } from "../quiet-motion";

const PHONE = "(max-width: 700px)";

/**
 * The landscape of the day's leading industry: a still, and over it, once the page has settled, a
 * silent clip of the same scene. One of the four stills loads: CSS shows the theme's, and
 * <picture> the screen's. The clip never loads for less motion, a data saver or a slow connection.
 */
export function TopPicture({ picture }: { picture: HomePicture }) {
  const frame = useRef<HTMLDivElement>(null);
  const { resolvedTheme } = useTheme();
  const moving = useQuietMotion(frame);
  const time = resolvedTheme === "light" ? "dawn" : "night";
  const settled = useSettled();
  return (
    <div ref={frame} className="sh-top-media" aria-hidden>
      {(["night", "dawn"] as const).map((one) => (
        <picture key={one} className={`sh-art-${one}`}>
          <source media={PHONE} srcSet={`${HOME_ART}/${picture}-${one}-tall.webp`} />
          {/* Cut to size and compressed by hand; lazy, so that the hidden one never loads. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={`${HOME_ART}/${picture}-${one}-wide.webp`}
            alt=""
            loading="lazy"
            fetchPriority="high"
            decoding="async"
          />
        </picture>
      ))}
      {/* Not before then: the server knows no theme, so a clip in the first drawing would not
          match its page, and React would draw the whole of it again. */}
      {settled && resolvedTheme && <Clip key={time} name={`${picture}-${time}`} moving={moving} />}
    </div>
  );
}

const slowConnection = () => {
  const { connection } = navigator as Navigator & { connection?: { effectiveType?: string } };
  return /2g|3g/.test(connection?.effectiveType ?? "");
};

/** After the page and its still, which a clip must not hold back. Never on a slow connection. */
function useSettled(): boolean {
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    if (slowConnection()) return;
    let idle = 0;
    const later = () => {
      idle = window.setTimeout(() => setSettled(true), 600);
    };
    if (document.readyState === "complete") later();
    else window.addEventListener("load", later, { once: true });
    return () => {
      window.clearTimeout(idle);
      window.removeEventListener("load", later);
    };
  }, []);
  return settled;
}

function Clip({ name, moving }: { name: string; moving: boolean }) {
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
    if (!video.src) {
      const shape = window.matchMedia(PHONE).matches ? "tall" : "wide";
      video.src = `${HOME_ART}/${name}-${shape}.mp4`;
    }
    // Refused by a battery saver, for one: the still stays.
    video.play().catch(() => undefined);
  }, [moving, name]);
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
