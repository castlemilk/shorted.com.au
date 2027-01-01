"use client";

import { getNewsSourceConfig } from "~/@/lib/news-sources";

interface NewsSourceBadgeProps {
  source: string;
  showLogo?: boolean;
  className?: string;
  /**
   * When false, render the badge span only (no anchor). Use inside rows that
   * are themselves links — nesting an <a> in an <a> is invalid HTML.
   */
  interactive?: boolean;
}

export function NewsSourceBadge({
  source,
  showLogo = true,
  className = "",
  interactive = true,
}: NewsSourceBadgeProps) {
  const config = getNewsSourceConfig(source);
  const displayName = config.name || source;

  const badge = (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium leading-none ${config.bgClass} ${className}`}
    >
      {showLogo && config.logo && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={config.logo}
          alt=""
          width={12}
          height={12}
          className="rounded-sm"
          loading="lazy"
        />
      )}
      {displayName}
    </span>
  );

  if (interactive && config.url) {
    return (
      <a
        href={config.url}
        target="_blank"
        rel="noopener noreferrer"
        className="hover:opacity-80 transition-opacity"
        onClick={(e) => e.stopPropagation()}
      >
        {badge}
      </a>
    );
  }

  return badge;
}

/** Check if a source is ASX announcements */
export function isASXSource(source: string): boolean {
  return source === "asx";
}
