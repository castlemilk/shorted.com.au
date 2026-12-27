"use client";

import Image from "next/image";
import { UPLIFT_ASSETS } from "~/@/components/uplift/assets";
import { useUpliftLook } from "~/@/components/uplift/look";

// One mark, three sizes. These are all the SAME canonical logo (the orange
// roaring bear the site header renders) — a size ladder, not a family of
// variants. logo-minimal.png is deliberately absent: it is a different design
// (bear + flames + down arrow) and listing it here implied a coherent set that
// does not exist. There is no vector: "logo 1.svg" is a 1MB SVG wrapping a
// raster, so the page invites an email instead of shipping a fake one.
// `uplift` is the mark that the redesign's header draws (uplift/primitives.tsx, Logo).
const LOGOS: Array<{ label: string; file: string; uplift: string; note: string }> = [
  {
    label: "Primary logo",
    file: "/icon-512.png",
    uplift: `${UPLIFT_ASSETS}/brand/mark-512.png`,
    note: "512 × 512 PNG — the full mark, best for print and large display",
  },
  {
    label: "Medium",
    file: "/icon-192.png",
    uplift: `${UPLIFT_ASSETS}/brand/mark-192.png`,
    note: "192 × 192 PNG — articles, cards, sidebars",
  },
  {
    label: "Icon mark",
    file: "/assets/logo-mark-48.png",
    uplift: `${UPLIFT_ASSETS}/brand/mark-48.png`,
    note: "48 × 48 PNG — favicons, avatars, inline credits",
  },
];

/** The logos to download: the mark of the look that the page is served in. */
export function PressLogos() {
  const uplift = useUpliftLook();
  return (
    <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
      {LOGOS.map((logo) => {
        const file = uplift ? logo.uplift : logo.file;
        return (
          <div
            key={logo.label}
            className="rounded-lg border border-border/60 p-4"
          >
            <div className="flex h-24 items-center justify-center rounded bg-muted/40">
              <Image
                src={file}
                alt={`Shorted.com.au ${logo.label.toLowerCase()}`}
                width={64}
                height={64}
                className="h-16 w-16 object-contain"
              />
            </div>
            <p className="mt-3 text-sm font-medium text-foreground">
              {logo.label}
            </p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {logo.note}
            </p>
            <a
              href={file}
              download
              className="mt-2 inline-block text-xs underline underline-offset-4 hover:text-foreground"
            >
              Download PNG
            </a>
          </div>
        );
      })}
    </div>
  );
}
