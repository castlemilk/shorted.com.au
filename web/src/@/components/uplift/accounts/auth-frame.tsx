import type { ReactNode } from "react";
import { SectionPicture, type SectionArt } from "../page/section-picture";
import { Slot } from "~/@/components/uplift/slot";

/** A form on the left and a section's picture on the right, in one card. A phone gets the form. */
export function AuthFrame({
  art,
  caption,
  foot,
  children,
}: {
  art: SectionArt;
  caption: ReactNode;
  foot?: ReactNode;
  children: ReactNode;
}) {
  return (
    <main id="content" className="sh-page sh-page--flat">
      <div className="sh-auth">
        <div className="sh-auth-side">
          <div className="sh-auth-form">
            <Slot>{children}</Slot>
          </div>
        </div>
        <aside className="sh-auth-art">
          <SectionPicture art={art} />
          <div className="sh-auth-cap">{caption}</div>
        </aside>
      </div>
      {foot && <p className="sh-auth-foot">{foot}</p>}
    </main>
  );
}

export function AuthCaption({
  kicker,
  title,
  children,
}: {
  kicker?: ReactNode;
  title: ReactNode;
  children?: ReactNode;
}) {
  return (
    <>
      {kicker && <p className="sh-auth-cap-kicker">{kicker}</p>}
      <p className="sh-auth-cap-title">{title}</p>
      {children && <p className="sh-auth-cap-sub">{children}</p>}
    </>
  );
}

export function AuthHead({ kicker, title, children }: { kicker?: string; title: string; children: ReactNode }) {
  return (
    <header className="sh-auth-head">
      {kicker && <p className="sh-kicker">{kicker}</p>}
      <h1>{title}</h1>
      <p>{children}</p>
    </header>
  );
}

/** The form's shape while the page works out where the visitor came from. */
export function AuthWait({ fields }: { fields: number }) {
  return (
    <div className="sh-auth-wait" role="status" aria-busy="true">
      <span className="sh-visually-hidden">Loading...</span>
      <span className="sh-auth-wait-button" />
      <span className="sh-auth-wait-rule" />
      {Array.from({ length: fields }, (_, index) => (
        <span key={index} className="sh-auth-wait-field" />
      ))}
      <span className="sh-auth-wait-button" />
    </div>
  );
}
