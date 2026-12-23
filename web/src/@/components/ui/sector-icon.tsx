import Image from "next/image";
import { LayoutGrid } from "lucide-react";

import { cn } from "@/lib/utils";
import { getSectorImagePath } from "@/lib/sector-images";
import { IconTile, type IconTileSize } from "./icon-tile";

/** The design's size steps, in px. */
const SECTOR_ICON_SIZES = { sm: 32, md: 40, lg: 56, xl: 96 } as const;

export type SectorIconSize = keyof typeof SECTOR_ICON_SIZES | number;

export interface SectorIconProps {
  /** The sector or industry name, as the API serves it ("Banks", "Software & Services"). */
  sector?: string | null;
  /** The same as `sector`: the spelling the ownership workspace uses. `sector` wins when both are given. */
  industry?: string | null;
  /** sm 32, md 40, lg 56, xl 96, or a number of px. Default md. */
  size?: SectorIconSize;
  /** Name it for a screen reader. Without one it is decorative (it sits beside the sector's name). */
  label?: string;
  className?: string;
}

/** The image's name for an industry: the file stem lib/sector-images.ts resolves it to. */
export function sectorIconName(industry: string | null | undefined): string {
  const path = getSectorImagePath(industry ?? "");
  return path.slice(path.lastIndexOf("/") + 1).replace(/\.webp$/, "");
}

/** The sizes the kit's IconTile draws, by px. */
const TILE_STEP: Partial<Record<number, IconTileSize>> = { 32: "sm", 40: "md", 56: "lg" };

function sizeInPx(size: SectorIconSize): number {
  return typeof size === "number" ? size : SECTOR_ICON_SIZES[size];
}

/**
 * A sector's picture: the same 256 x 256 cutout the landing page, the treemap
 * and the industry pages draw (`/assets/sectors-v2`, resolved by
 * lib/sector-images.ts). The box is always reserved, so a sector never moves
 * the line it sits on.
 *
 * Under 32px it is the bare cutout (an inline marker beside a name). From
 * 32px it sits on a muted tile; there an unknown or unclassified sector
 * (resolved to "other") is the kit's neutral grid IconTile, not a borrowed picture.
 */
export function SectorIcon({ sector, industry, size = "md", label, className }: SectorIconProps) {
  const name = sector ?? industry ?? null;
  const px = sizeInPx(size);
  const stem = sectorIconName(name);
  const a11y = label ? ({ role: "img", "aria-label": label } as const) : ({ "aria-hidden": true } as const);

  if (px < 32) {
    return (
      <span
        {...a11y}
        data-sector-icon={stem}
        className={cn("inline-block shrink-0 align-[-0.15em]", className)}
        style={{ width: px, height: px }}
      >
        <Image src={getSectorImagePath(name ?? "")} alt="" width={px} height={px} className="rounded-sm" />
      </span>
    );
  }

  const tile = cn(
    "inline-grid shrink-0 place-items-center overflow-hidden bg-muted align-middle shadow-[inset_0_0_0_1px_hsl(var(--border))]",
    className,
  );
  const box = { width: px, height: px, borderRadius: Math.round(px * 0.26) };

  if (stem === "other") {
    // The kit's neutral IconTile at its three sizes; any other size gets the
    // same tile drawn here, so the reserved box is still exactly `px`.
    const step = TILE_STEP[px];
    if (step) {
      return (
        <span data-sector-icon={stem} className="contents">
          <IconTile icon={LayoutGrid} size={step} tone="neutral" label={label} className={className} />
        </span>
      );
    }
    return (
      <span
        {...a11y}
        data-sector-icon={stem}
        className={cn(
          "inline-grid shrink-0 place-items-center bg-sunken align-middle text-foreground ring-1 ring-inset ring-border",
          className,
        )}
        style={box}
      >
        <LayoutGrid aria-hidden="true" strokeWidth={1.75} style={{ width: px * 0.46, height: px * 0.46 }} />
      </span>
    );
  }

  const inner = Math.round(px * 0.8);
  return (
    <span {...a11y} data-sector-icon={stem} className={tile} style={box}>
      <Image
        src={getSectorImagePath(name ?? "")}
        alt=""
        width={inner}
        height={inner}
        className="object-contain"
        style={{ width: inner, height: inner }}
      />
    </span>
  );
}
