"use client";

import type { ComponentProps, ReactNode } from "react";
import { GoogleLogo } from "~/@/components/ui/google-logo";
import { cx } from "../format";
import { Button, Icon, TextLink } from "../primitives";

/** The parts the sign-in and sign-up forms share. */

export function Spinner() {
  return <span className="sh-spinner" aria-hidden />;
}

export function GoogleButton({ busy, ...rest }: { busy: boolean } & Pick<ComponentProps<"button">, "onClick" | "disabled">) {
  return (
    <Button size="lg" className="sh-btn--full sh-btn--mark" aria-busy={busy} {...rest}>
      {busy ? <Spinner /> : <GoogleLogo className="sh-auth-google" />}
      Continue with Google
    </Button>
  );
}

export function Or({ children }: { children: ReactNode }) {
  return (
    <p className="sh-auth-or">
      <span>{children}</span>
    </p>
  );
}

export function AuthField({
  id,
  label,
  aside,
  children,
  className,
  ...input
}: { id: string; label: ReactNode; aside?: ReactNode; children?: ReactNode } & ComponentProps<"input">) {
  return (
    <div className="sh-field">
      <span className="sh-auth-label">
        <label className="sh-field-label" htmlFor={id}>
          {label}
        </label>
        {aside}
      </span>
      <span className="sh-auth-input">
        <input id={id} className={cx("sh-input", className)} {...input} />
        {children}
      </span>
    </div>
  );
}

export function AuthError({ children }: { children: ReactNode }) {
  return (
    <p className="sh-form-error" role="alert">
      <Icon name="info" size={18} />
      <span>{children}</span>
    </p>
  );
}

export function Submit({
  busy,
  disabled,
  wait,
  quiet,
  children,
}: {
  busy: boolean;
  disabled: boolean;
  /** The label while it works. */
  wait: string;
  /** Another button above is the page's main one. */
  quiet?: boolean;
  children: string;
}) {
  return (
    <Button
      type="submit"
      variant={quiet ? "secondary" : "primary"}
      size="lg"
      className="sh-btn--full sh-btn--mark"
      disabled={disabled}
    >
      {busy && <Spinner />}
      {busy ? wait : children}
    </Button>
  );
}

export function Legal({ doing }: { doing: string }) {
  return (
    <p className="sh-auth-legal">
      By {doing}, you agree to our <TextLink href="/terms">Terms of Service</TextLink> and{" "}
      <TextLink href="/privacy">Privacy Policy</TextLink>
    </p>
  );
}
