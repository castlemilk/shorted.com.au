"use client";

import { type VariantProps } from "class-variance-authority";

import { signInAction } from "~/app/actions/auth";
import { buttonVariants } from "~/@/components/ui/button";
import { cn } from "~/@/lib/utils";

interface SignInProps extends VariantProps<typeof buttonVariants> {
  className?: string;
}

/**
 * The sign-in button: a server-action form whose submit button is drawn by
 * `buttonVariants`, so it follows the button in both looks.
 *
 * Today's site (no `data-ui="uplift"` on `<html>`) adds its own accent on top,
 * the one this button had when it was a hand-copied fork of the variants:
 * bold, 20px side padding, wrapping allowed, and a lift under the pointer
 * (`hover:scale-105 active:scale-95`). The transition names `transform` so
 * the lift animates, the variant still needs its hover fill, and box-shadow
 * carries the glow. No resting shadow: this is the most-seen control in the
 * product and a glow left switched on at rest is decoration (DESIGN.md §4).
 * The weight, the lift and the wrapping are `classic:` only; the padding reads
 * `--signin-px` (src/styles/uplift/controls.css), so the uplift gets the
 * plain button's 12px and a caller's `px-*` still wins in both looks.
 */
export function SignIn({
  variant = "default",
  size = "sm",
  className,
}: SignInProps = {}) {
  return (
    <form action={signInAction}>
      <button
        type="submit"
        className={cn(
          buttonVariants({ variant, size }),
          "classic:whitespace-normal classic:font-bold transition-[transform,background-color,color,box-shadow] duration-200 ease-out classic:hover:scale-105 classic:active:scale-95 px-[var(--signin-px,1.25rem)]",
          className,
        )}
      >
        Sign in
      </button>
    </form>
  );
}
