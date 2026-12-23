import { useId } from "react";
import { Search } from "lucide-react";

import { cn } from "~/@/lib/utils";

const sizes = {
  md: { box: "h-10 rounded-md pl-3 pr-2 gap-2", input: "text-sm", icon: "size-[18px]" },
  lg: { box: "h-14 rounded-lg pl-[18px] pr-3 gap-3", input: "text-[17px]", icon: "size-[22px]" },
} as const;

/**
 * A search box (DESIGN.md, `.sh-search`): a GET form, so it works with
 * JavaScript off. Enter submits `?<name>=<text>` to `action` (implicit
 * submission of a one-field form; no button is drawn). The label is visually
 * hidden but names the field, and the form is a `search` landmark.
 *
 * No "/" key hint is drawn: the app has no shortcut for it.
 */
export function SearchField({
  action = "/search",
  name = "q",
  size = "md",
  label = "Search ASX stocks",
  placeholder = "Search a ticker or company",
  defaultValue,
  className,
}: {
  action?: string;
  name?: string;
  size?: "md" | "lg";
  /** The field's accessible name. */
  label?: string;
  placeholder?: string;
  defaultValue?: string;
  className?: string;
}) {
  const id = useId();
  const s = sizes[size];
  return (
    <form
      role="search"
      action={action}
      method="get"
      className={cn(
        "flex min-w-0 items-center border border-input bg-sunken text-muted-foreground transition-[border-color,box-shadow] duration-fast ease-out hover:border-border-strong focus-within:border-ring focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2 focus-within:ring-offset-background",
        s.box,
        className,
      )}
    >
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <Search aria-hidden className={cn("shrink-0", s.icon)} />
      <input
        id={id}
        type="search"
        name={name}
        defaultValue={defaultValue}
        placeholder={placeholder}
        enterKeyHint="search"
        className={cn(
          "h-full min-w-0 flex-1 border-0 bg-transparent text-foreground outline-none placeholder:text-muted-foreground focus-visible:outline-none",
          s.input,
        )}
      />
    </form>
  );
}
