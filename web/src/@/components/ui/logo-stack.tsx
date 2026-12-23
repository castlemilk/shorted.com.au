import { cn } from "@/lib/utils";
import { StockLogo } from "./stock-logo";

export interface LogoStackProps {
  items: readonly { code: string; src?: string | null }[];
  /** Each logo's edge in px. Default 24. */
  size?: number;
  /** How many logos to draw before "+N". Default 5. */
  max?: number;
  className?: string;
}

/**
 * Overlapping company logos for a row or a card. Read as one picture: its name
 * is the list of codes, and "+N" says how many were not drawn.
 */
export function LogoStack({ items, size = 24, max = 5, className }: LogoStackProps) {
  if (items.length === 0) return null;
  const shown = items.slice(0, Math.max(1, max));
  const extra = items.length - shown.length;
  const name = items.map((item) => item.code.toUpperCase()).join(", ");

  return (
    <span role="img" aria-label={name} className={cn("inline-flex items-center", className)}>
      {shown.map((item, index) => (
        <span
          key={`${item.code}-${index}`}
          className={cn("inline-flex ring-2 ring-card", index > 0 && "-ml-1.5")}
          style={{ borderRadius: Math.round(size * 0.28) }}
        >
          <StockLogo code={item.code} src={item.src} size={size} />
        </span>
      ))}
      {extra > 0 ? (
        <span aria-hidden="true" className="ml-1.5 font-mono text-xs tabular-nums text-muted-foreground">
          +{extra}
        </span>
      ) : null}
    </span>
  );
}
