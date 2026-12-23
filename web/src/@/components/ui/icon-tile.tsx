import type { LucideIcon } from "lucide-react";

import { cn } from "~/@/lib/utils";

export type IconTileSize = "sm" | "md" | "lg";
export type IconTileTone = "coral" | "neutral" | "info" | "gain" | "loss" | "warn";

const SIZE: Record<IconTileSize, { box: string; icon: string }> = {
  sm: { box: "size-8 rounded-[9px]", icon: "size-4" },
  md: { box: "size-10 rounded-[11px]", icon: "size-5" },
  lg: { box: "size-14 rounded-xl", icon: "size-[26px]" },
};

// gain and loss are for direction only (a rising or falling figure), never a
// category. The icon is a graphic, so it needs 3:1 against its tile, which
// every pair here clears in both themes.
const TONE: Record<IconTileTone, string> = {
  coral: "bg-primary-soft text-primary",
  neutral: "bg-sunken text-foreground ring-1 ring-inset ring-border",
  info: "bg-info/15 text-info",
  gain: "bg-gain-soft text-gain",
  loss: "bg-loss-soft text-loss",
  warn: "bg-warn/15 text-warn",
};

export interface IconTileProps {
  icon: LucideIcon;
  /** 32px, 40px (default) or 56px. */
  size?: IconTileSize;
  tone?: IconTileTone;
  /** Name it for a screen reader; without one the tile is decorative. */
  label?: string;
  className?: string;
}

/** An icon on a soft rounded square. */
export function IconTile({ icon: Icon, size = "md", tone = "coral", label, className }: IconTileProps) {
  const s = SIZE[size];
  return (
    <span
      {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}
      className={cn("inline-grid flex-none place-items-center", s.box, TONE[tone], className)}
    >
      <Icon className={s.icon} aria-hidden="true" />
    </span>
  );
}

export default IconTile;
