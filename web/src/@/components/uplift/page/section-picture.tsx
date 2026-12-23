"use client";

import { useEffect, useRef } from "react";
import { UPLIFT_ASSETS } from "../assets";
import { useQuietMotion } from "../quiet-motion";

/** What stays in view when the frame is narrower than the picture. */
const FOCUS = {
  strategies: "46%",
  themes: "92%",
  learn: "20%",
  reports: "42%",
  housing: "64%",
  economy: "40%",
  pro: "82%",
  developers: "84%",
} as const;
export type SectionArt = keyof typeof FOCUS;

const LOOKS = [
  { time: "night", className: "sh-art-night" },
  { time: "dawn", className: "sh-art-dawn" },
] as const;

/**
 * A section's picture beside its heading, with a clip that plays while it is on screen. The
 * still is always there; CSS hides the other theme's, and a hidden lazy image is not fetched.
 */
export function SectionPicture({ art }: { art: SectionArt }) {
  const frame = useRef<HTMLDivElement>(null);
  const moving = useQuietMotion(frame);
  return (
    <div ref={frame} className="sh-phead-art" aria-hidden>
      {LOOKS.map(({ time, className }) => (
        <span key={time} className={className}>
          {/* One size, already webp: the image service would only send it again. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={`${UPLIFT_ASSETS}/sections/${art}-${time}.webp`}
            alt=""
            width={1536}
            height={864}
            loading="lazy"
            decoding="async"
            style={{ objectPosition: `${FOCUS[art]} 50%` }}
          />
          <Clip src={`${UPLIFT_ASSETS}/sections/${art}-${time}.mp4`} on={moving} focus={FOCUS[art]} />
        </span>
      ))}
    </div>
  );
}

/** No address until it may play and its theme is the one showing. */
function Clip({ src, on, focus }: { src: string; on: boolean; focus: string }) {
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const element = video.current;
    // A video inside the hidden theme has no box.
    if (!element?.offsetParent) return;
    if (!on) {
      element.pause();
      return;
    }
    if (!element.src) element.src = src;
    element.play().catch(() => undefined);
  }, [on, src]);
  return (
    <video
      ref={video}
      className="sh-phead-clip"
      muted
      loop
      playsInline
      preload="none"
      tabIndex={-1}
      style={{ objectPosition: `${focus} 50%` }}
      onPlaying={(event) => event.currentTarget.classList.add("is-on")}
    />
  );
}
