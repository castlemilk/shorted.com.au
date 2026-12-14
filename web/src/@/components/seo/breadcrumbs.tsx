"use client";

import Link from "next/link";
import { ChevronRight, House } from "lucide-react";
import { Fragment } from "react";
import { JsonLd } from "~/@/components/seo/json-ld";

interface BreadcrumbItem {
  label: string;
  href: string;
}

interface BreadcrumbsProps {
  items: BreadcrumbItem[];
  className?: string;
  /**
   * Forwarded to every link when set. By default the ubiquitous Home link loads
   * on navigation and the other crumbs retain Next's viewport prefetch.
   */
  prefetch?: boolean;
}

export function Breadcrumbs({
  items,
  className = "",
  prefetch,
}: BreadcrumbsProps) {
  return (
    <nav
      aria-label="Breadcrumb"
      className={`flex items-center space-x-1 text-sm text-muted-foreground ${className}`}
    >
      <Link
        href="/"
        prefetch={prefetch ?? false}
        className="flex items-center hover:text-foreground transition-colors"
        aria-label="Home"
      >
        <House className="h-4 w-4" />
      </Link>

      {items.map((item, index) => (
        <Fragment key={item.href}>
          <ChevronRight className="h-4 w-4" />
          {index === items.length - 1 ? (
            <span className="font-medium text-foreground" aria-current="page">
              {item.label}
            </span>
          ) : (
            <Link
              href={item.href}
              prefetch={prefetch}
              className="hover:text-foreground transition-colors"
            >
              {item.label}
            </Link>
          )}
        </Fragment>
      ))}
    </nav>
  );
}

// Structured data for breadcrumbs
export function BreadcrumbStructuredData({
  items,
}: {
  items: BreadcrumbItem[];
}) {
  const structuredData = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      {
        "@type": "ListItem",
        position: 1,
        name: "Home",
        item: "https://shorted.com.au/",
      },
      ...items.map((item, index) => ({
        "@type": "ListItem",
        position: index + 2,
        name: item.label,
        item: `https://shorted.com.au${item.href}`,
      })),
    ],
  };

  return (
    <JsonLd data={structuredData} />
  );
}
