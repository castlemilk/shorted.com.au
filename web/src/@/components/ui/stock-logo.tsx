import { cn } from "@/lib/utils";
import { StockLogoImg } from "./stock-logo-img";

export interface StockLogoProps {
  /** The ASX code. Its first letters are the fallback when there is no logo. */
  code: string;
  /** The logo's URL. Missing, empty or failing: the initials show. */
  src?: string | null;
  /** The tile's edge in px. Default 20. Three initials from 28px up, two below. */
  size?: number;
  /** Name it for a screen reader ("BHP Group logo"). Without one it is decorative. */
  label?: string;
  className?: string;
}

/** The initials a tile shows when there is no logo: letters and digits only, uppercase. */
export function logoInitials(code: string, size: number): string {
  return code
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, size >= 28 ? 3 : 2);
}

/**
 * A company's logo on a light tile, so a dark mark stays visible on the dark
 * theme. Server-rendered: the initials sit BEHIND the image, so with no logo,
 * or a logo that fails to load, the tile still names the company. Only the
 * image is a client leaf.
 */
export function StockLogo({ code, src, size = 20, label, className }: StockLogoProps) {
  const initials = logoInitials(code, size);
  return (
    <span
      {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}
      data-stock-logo={code.toUpperCase()}
      className={cn(
        "relative inline-flex shrink-0 select-none items-center justify-center overflow-hidden bg-primary-soft align-middle font-mono font-semibold leading-none tracking-[-0.02em] text-primary shadow-[inset_0_0_0_1px_hsl(var(--border))]",
        className,
      )}
      style={{
        width: size,
        height: size,
        borderRadius: Math.round(size * 0.24),
        fontSize: Math.max(7, Math.round(size * 0.36)),
      }}
    >
      <span aria-hidden="true">{initials}</span>
      {src ? <StockLogoImg src={src} size={size} /> : null}
    </span>
  );
}
