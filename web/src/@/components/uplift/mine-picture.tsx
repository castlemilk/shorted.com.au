"use client";

import { useEffect, useRef, useState } from "react";
import { useTheme } from "next-themes";
import { UPLIFT_ASSETS } from "./assets";
import { createPitGlow, type PitGlow } from "./pit-glow";
import { useQuietMotion } from "./quiet-motion";

const BASE = `${UPLIFT_ASSETS}/footer`;
/** The light one stands on the grey of the home page, and its clip is of that same art. */
const LIGHT = `${UPLIFT_ASSETS}/atlas/mine`;
const STILLS = {
  dark: {
    src: `${BASE}/mine-1536.webp`,
    srcSet: [1024, 1536, 2560].map((width) => `${BASE}/mine-${width}.webp ${width}w`).join(", "),
  },
  light: { src: `${LIGHT}.webp`, srcSet: `${LIGHT}-1080.webp 1080w, ${LIGHT}.webp 1920w` },
};
const CLIPS = { dark: `${BASE}/mine-dark.mp4`, light: `${LIGHT}.mp4` };

/**
 * The open-cut mine under the footer's links: a still, and over it, only while it is on
 * screen, the pit's glow and a clip of haul trucks and diggers at work. The clip shows through
 * a mask, so everything that does not move stays the sharp still.
 *
 * Nothing here is fetched until it is needed. Both stills are lazy and CSS shows one, so the
 * other never loads; the theme's clip (0.7 MB) and the glow's map wait until the picture is seen,
 * and never load for reduced motion or a data saver.
 */
export function MinePicture() {
  const frame = useRef<HTMLDivElement>(null);
  const { resolvedTheme } = useTheme();
  const moving = useQuietMotion(frame);
  const theme = resolvedTheme === "light" ? "light" : "dark";

  return (
    <div ref={frame} className="sh-footer-pic" aria-hidden>
      {(["dark", "light"] as const).map((look) => (
        // Hand-compressed widths; the optimizer would re-encode a year-cached file.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          key={look}
          className={look === "dark" ? "sh-art-night" : "sh-art-dawn"}
          {...STILLS[look]}
          sizes="(max-width: 900px) 165vw, 100vw"
          alt=""
          width={2560}
          height={1707}
          loading="lazy"
          decoding="async"
        />
      ))}
      <TruckClip key={`clip-${theme}`} theme={theme} moving={moving} />
      <Glow key={`glow-${theme}`} theme={theme} moving={moving} />
    </div>
  );
}

function TruckClip({ theme, moving }: { theme: "dark" | "light"; moving: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const clip = CLIPS[theme];
  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    if (!moving) {
      video.pause();
      return;
    }
    // React sets `muted` late, and a clip with sound may not start by itself.
    video.muted = true;
    if (!video.src) video.src = clip;
    // Refused by a battery saver, for one: the still stays.
    video.play().catch(() => undefined);
  }, [moving, clip]);
  const mask = `url(${BASE}/mine-${theme}-mask.webp)`;
  return (
    <video
      ref={ref}
      muted
      loop
      playsInline
      preload="none"
      tabIndex={-1}
      width={1920}
      height={1080}
      onPlaying={() => setPlaying(true)}
      style={
        playing
          ? { opacity: 1, WebkitMaskImage: mask, maskImage: mask }
          : // The mask is a request of its own; it waits with the clip.
            undefined
      }
    />
  );
}

function Glow({ theme, moving }: { theme: "dark" | "light"; moving: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [map, setMap] = useState<HTMLImageElement | null>(null);
  const glow = useRef<PitGlow | null>(null);
  const [lit, setLit] = useState(false);

  useEffect(() => {
    if (!moving || map) return;
    const image = new Image();
    image.onload = () => setMap(image);
    image.src = `${BASE}/pit-${theme}.webp`;
    return () => {
      image.onload = null;
    };
  }, [moving, map, theme]);

  useEffect(() => {
    if (!moving || !map || !ref.current) return;
    const canvas = ref.current;
    glow.current ??= createPitGlow(canvas, map, theme === "light");
    const running = glow.current;
    if (!running) return;
    const lost = () => {
      running.stop();
      setLit(false);
    };
    canvas.addEventListener("webglcontextlost", lost);
    running.start();
    setLit(true);
    return () => {
      canvas.removeEventListener("webglcontextlost", lost);
      running.stop();
    };
  }, [moving, map, theme]);

  return <canvas ref={ref} style={lit ? { opacity: 1 } : undefined} />;
}
