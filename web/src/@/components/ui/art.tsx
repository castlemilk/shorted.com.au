import Image from "next/image";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

export interface ArtProps {
  /** The still picture (a path under /public, or a host next.config allows). */
  src: string;
  /** Describe the picture when it carries meaning; leave empty when it is decoration. */
  alt?: string;
  /** The box's aspect ratio as CSS writes it. Default "3/2". */
  ratio?: string;
  /** The `sizes` hint for the responsive image. Default "100vw". */
  sizes?: string;
  /** Load it eagerly: only for a picture in the first screen. */
  priority?: boolean;
  className?: string;
  /** A caption, set over a dark scrim at the bottom of the picture. */
  children?: ReactNode;
}

/**
 * A still picture from the brand art set, cropped to a ratio box, with an
 * optional caption over a bottom scrim. No motion. The scrim and its text are
 * the same in both themes, because they sit on a picture, not on the page.
 */
export function Art({ src, alt = "", ratio = "3/2", sizes = "100vw", priority = false, className, children }: ArtProps) {
  return (
    <figure
      className={cn(
        "relative isolate m-0 overflow-hidden rounded-lg bg-sunken",
        children &&
          "after:absolute after:inset-0 after:z-[1] after:bg-gradient-to-b after:from-[hsl(var(--returns-ink)/0)] after:from-35% after:to-[hsl(var(--returns-ink)/0.86)] after:content-['']",
        className,
      )}
      style={{ aspectRatio: ratio }}
    >
      <Image src={src} alt={alt} fill sizes={sizes} priority={priority} className="object-cover" />
      {children ? (
        <figcaption className="absolute inset-x-0 bottom-0 z-[2] flex flex-col gap-1.5 p-5 text-[hsl(var(--returns-paper))]">
          {children}
        </figcaption>
      ) : null}
    </figure>
  );
}
