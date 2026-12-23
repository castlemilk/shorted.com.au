import { Children, cloneElement, isValidElement, useId, type ReactNode } from "react";

import { cn } from "~/@/lib/utils";

/** The ids `Field` gives its hint and its error, for a control wired by hand. */
export function fieldIds(controlId: string) {
  return { hint: `${controlId}-hint`, error: `${controlId}-error` };
}

type ControlProps = {
  id?: string;
  "aria-describedby"?: string;
  "aria-invalid"?: boolean | "true" | "false";
};

/**
 * A form field (DESIGN.md, `.sh-field`): the label, the control, and under it
 * either an error or a hint, never both (the error replaces the hint).
 *
 * Wiring. When `children` is a single element, `Field` clones it with the id
 * the label points at (its own `id`, else `htmlFor`, else a generated one),
 * `aria-describedby` naming the hint or error (added to any the control
 * already has), and `aria-invalid` when there is an error. So
 * `<Field label="Email" error={e}><Input type="email" /></Field>` is complete.
 * When the control is not a single element (a Radix `Select`, a group), pass
 * `htmlFor` with the control's id and wire `aria-describedby` yourself from
 * `fieldIds(id)`.
 */
export function Field({
  label,
  hint,
  error,
  htmlFor,
  className,
  children,
}: {
  label: string;
  hint?: string;
  error?: string;
  /** The control's id. Optional when the child is a single element. */
  htmlFor?: string;
  className?: string;
  children: ReactNode;
}) {
  const generated = useId();
  const only = Children.count(children) === 1 && isValidElement<ControlProps>(children) ? children : null;
  const controlId = only?.props.id ?? htmlFor ?? generated;
  const ids = fieldIds(controlId);
  const describedBy = error ? ids.error : hint ? ids.hint : undefined;

  const control = only
    ? cloneElement(only, {
        id: controlId,
        "aria-describedby": [only.props["aria-describedby"], describedBy].filter(Boolean).join(" ") || undefined,
        "aria-invalid": error ? true : only.props["aria-invalid"],
      })
    : children;

  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <label htmlFor={controlId} className="text-label text-foreground">
        {label}
      </label>
      {control}
      {error ? (
        <p id={ids.error} className="text-xs text-destructive">
          {error}
        </p>
      ) : hint ? (
        <p id={ids.hint} className="text-xs text-muted-foreground">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
