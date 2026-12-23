import { cn } from "~/@/lib/utils";

/**
 * The shorted mark: a geometric bear's head, drawn inline so it is crisp at
 * every size and costs no request. With the wordmark the mark is decorative
 * and the text names the brand; alone it is an image named "shorted".
 *
 * The brand colours are fixed, not theme tokens: the mark looks the same on
 * both themes. `tone="mono"` draws it in the current text colour instead, for
 * places where a coloured mark would compete (a dense footer, a print view).
 */
export interface LogoProps {
  /** The mark's edge in pixels. The header uses 26, the footer 32. */
  size?: number;
  /** Show the lowercase "shorted" wordmark beside the mark. */
  wordmark?: boolean;
  tone?: "brand" | "mono";
  className?: string;
}

const BRAND = { face: "#FF4D2E", muzzle: "#F5F3EF", nose: "#0E0E10" } as const;

export function Logo({ size = 28, wordmark = true, tone = "brand", className }: LogoProps) {
  const mono = tone === "mono";
  const face = mono ? "currentColor" : BRAND.face;
  const muzzle = mono ? "hsl(var(--background))" : BRAND.muzzle;
  const nose = mono ? "currentColor" : BRAND.nose;

  return (
    <span
      className={cn("inline-flex shrink-0 items-center text-foreground", className)}
      style={{ gap: Math.round(size * 0.32) }}
    >
      <svg
        viewBox="0 0 100 100"
        width={size}
        height={size}
        strokeLinejoin="round"
        className="shrink-0"
        {...(wordmark ? { "aria-hidden": true } : { role: "img", "aria-label": "shorted" })}
      >
        <g fill={face} stroke={face} strokeWidth={3}>
          <path d="M9 22 L22 12 L33 22 L20 33 Z" />
          <path d="M91 22 L78 12 L67 22 L80 33 Z" />
          <path d="M24 20 H76 L91 36 L96 56 L84 74 L64 91 H36 L16 74 L4 56 L9 36 Z" />
        </g>
        <g fill={muzzle} stroke={muzzle} strokeWidth={1.5}>
          <path d="M25 44 L41 50 L31 53 Z" />
          <path d="M75 44 L59 50 L69 53 Z" />
          <path d="M38 58 H62 L71 72 L62 89 H38 L29 72 Z" />
        </g>
        <path d="M42 64 H58 L50 75 Z" fill={nose} stroke={nose} strokeWidth={3} />
      </svg>
      {wordmark ? (
        <span
          className="font-display font-semibold leading-none tracking-[-0.03em]"
          style={{ fontSize: Math.round(size * 0.78) }}
        >
          shorted
        </span>
      ) : null}
    </span>
  );
}

export default Logo;
