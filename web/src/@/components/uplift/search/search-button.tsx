"use client";

import Link from "next/link";
import { isPlainLeftClick } from "~/@/lib/utils";
import { cx } from "../format";
import { Icon } from "../primitives";
import { openSearch } from "./open";

/**
 * The way into the search: drawn as a field in the header and on the home page. It is a link to
 * the search page, so it works before and without JavaScript.
 */
export function SearchButton({ large }: { large?: boolean }) {
  return (
    <Link
      href="/search"
      prefetch={false}
      aria-label="Search"
      aria-haspopup="dialog"
      aria-keyshortcuts="Meta+K Control+K /"
      className={cx("sh-search sh-find-open", large ? "sh-search--lg" : "sh-find-open--bar")}
      onClick={(event) => {
        if (isPlainLeftClick(event) && openSearch()) event.preventDefault();
      }}
    >
      <Icon name="search" size={large ? 22 : 18} />
      <span className="sh-find-open-text">
        {large ? "Search a ticker or company" : "Search stocks"}
      </span>
      <kbd aria-hidden>/</kbd>
    </Link>
  );
}
