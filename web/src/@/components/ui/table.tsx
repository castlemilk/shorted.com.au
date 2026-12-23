import * as React from "react";

import { cn } from "~/@/lib/utils";

/**
 * The table shell. Under the UI uplift (`<html data-ui="uplift">`) the heads
 * become label-style (mono, uppercase, 11px), rows sit on quieter hairlines
 * and fill faintly under the pointer, and the caption becomes a footnote row.
 * Root sizes, padding and colours read component variables whose classic
 * values are main's (src/styles/uplift/surfaces.css), so a caller's class wins
 * in both looks.
 *
 * Two additive props, inert unless used: `density="compact"` on the table
 * tightens the rows, and `numeric` on a head or cell right-aligns it in
 * tabular digits.
 */
type TableProps = React.HTMLAttributes<HTMLTableElement> & {
  /** Row height: `default`, or `compact` for long lists. */
  density?: "default" | "compact";
};

const Table = React.forwardRef<HTMLTableElement, TableProps>(
  ({ className, density = "default", ...props }, ref) => (
    <div className="w-full relative overflow-auto">
      <table
        ref={ref}
        data-density={density === "compact" ? "compact" : undefined}
        className={cn("group/table w-full caption-bottom text-sm", className)}
        {...props}
      />
    </div>
  ),
);
Table.displayName = "Table";

const TableHeader = React.forwardRef<
  HTMLTableSectionElement,
  React.HTMLAttributes<HTMLTableSectionElement>
>(({ className, ...props }, ref) => (
  <thead
    ref={ref}
    className={cn(
      "[&_tr]:border-b uplift:[&_tr]:border-border uplift:[&_tr]:hover:bg-transparent",
      className,
    )}
    {...props}
  />
));
TableHeader.displayName = "TableHeader";

const TableBody = React.forwardRef<
  HTMLTableSectionElement,
  React.HTMLAttributes<HTMLTableSectionElement>
>(({ className, ...props }, ref) => (
  <tbody
    ref={ref}
    className={cn("[&_tr:last-child]:border-0", className)}
    {...props}
  />
));
TableBody.displayName = "TableBody";

const TableFooter = React.forwardRef<
  HTMLTableSectionElement,
  React.HTMLAttributes<HTMLTableSectionElement>
>(({ className, ...props }, ref) => (
  <tfoot
    ref={ref}
    className={cn(
      "border-t bg-[var(--table-foot-bg,hsl(var(--muted)_/_0.5))] font-medium [&>tr]:last:border-b-0",
      className,
    )}
    {...props}
  />
));
TableFooter.displayName = "TableFooter";

const TableRow = React.forwardRef<
  HTMLTableRowElement,
  React.HTMLAttributes<HTMLTableRowElement>
>(({ className, ...props }, ref) => (
  <tr
    ref={ref}
    className={cn(
      "border-b border-[hsl(var(--table-line,var(--border)))] transition-colors uplift:duration-fast uplift:ease-out hover:bg-[var(--table-row-hover,hsl(var(--muted)_/_0.5))] data-[state=selected]:bg-[hsl(var(--table-row-selected,var(--muted)))]",
      className,
    )}
    {...props}
  />
));
TableRow.displayName = "TableRow";

type CellExtras = {
  /** A figure column: right aligned, tabular digits. */
  numeric?: boolean;
};

const TableHead = React.forwardRef<
  HTMLTableCellElement,
  React.ThHTMLAttributes<HTMLTableCellElement> & CellExtras
>(({ className, numeric, ...props }, ref) => (
  <th
    ref={ref}
    className={cn(
      "sf-th h-[var(--table-head-h,3rem)] px-4 text-left align-middle font-[number:var(--table-head-weight,500)] text-muted-foreground [&:has([role=checkbox])]:pr-0",
      "group-data-[density=compact]/table:h-9 group-data-[density=compact]/table:py-2",
      numeric && "text-right",
      className,
    )}
    {...props}
  />
));
TableHead.displayName = "TableHead";

const TableCell = React.forwardRef<
  HTMLTableCellElement,
  React.TdHTMLAttributes<HTMLTableCellElement> & CellExtras
>(({ className, numeric, ...props }, ref) => (
  <td
    ref={ref}
    className={cn(
      "px-4 py-[var(--td-py,1rem)] align-middle [&:has([role=checkbox])]:pr-0",
      "group-data-[density=compact]/table:py-2.5",
      numeric && "text-right tabular-nums",
      className,
    )}
    {...props}
  />
));
TableCell.displayName = "TableCell";

const TableCaption = React.forwardRef<
  HTMLTableCaptionElement,
  React.HTMLAttributes<HTMLTableCaptionElement>
>(({ className, ...props }, ref) => (
  <caption
    ref={ref}
    className={cn(
      "sf-caption mt-[var(--table-caption-mt,1rem)] border-t-[length:var(--table-caption-rule,0px)] border-[hsl(var(--table-caption-line,var(--border)))] text-[length:var(--table-caption-size,0.875rem)] leading-[var(--table-caption-leading,1.25rem)] text-muted-foreground",
      className,
    )}
    {...props}
  />
));
TableCaption.displayName = "TableCaption";

export {
  Table,
  TableHeader,
  TableBody,
  TableFooter,
  TableHead,
  TableRow,
  TableCell,
  TableCaption,
};
