"use client";

import { RangePicker, type RangePickerProps } from "~/@/components/ui/range-picker";

export type { RangeOption } from "~/@/components/ui/range-picker";

/**
 * Two to four mutually exclusive views of the same thing (DESIGN.md,
 * `Segmented`): the range picker's control and keyboard model under a
 * different name, labelled "View" by default.
 */
export function Segmented<T extends string>({ label = "View", ...props }: RangePickerProps<T>) {
  return <RangePicker<T> label={label} {...props} />;
}
