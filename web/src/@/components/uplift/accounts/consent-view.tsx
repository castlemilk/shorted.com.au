import type { ReactNode } from "react";
import type { ConsentDescribeResult } from "~/app/oauth/authorize/actions";
import { scopeNotes } from "~/app/oauth/authorize/scope-notes";
import type { useConsent } from "~/app/oauth/authorize/use-consent";
import { Button, Icon, IconTile, Logo } from "../primitives";
import type { IconName } from "../icons";
import { AuthError, Spinner } from "./auth-parts";
import { consentProblem } from "./plain-words";

/**
 * The consent screen: who asks, what they can do with it and where it is delivered, all from the
 * authorization server's own description of the request.
 */
export function ConsentView({
  described,
  userEmail,
  pending,
  failure,
  handoff,
  decide,
}: {
  described: ConsentDescribeResult;
  userEmail: string | null;
} & ReturnType<typeof useConsent>) {
  // A request the server will not honour never reaches the buttons: there is nothing to decide.
  if (!described.ok) {
    return (
      <Card icon="info" title={<>This request can&rsquo;t be completed</>} lead={consentProblem(described.error)}>
        <p className="sh-consent-fine">
          Nothing has been shared. You can close this window and try connecting again from the
          application.
        </p>
        <p className="sh-consent-fine">
          If you ask for help, quote <code>{`${described.error}: ${described.description}`}</code>
        </p>
      </Card>
    );
  }

  const { details } = described;
  const client = details.clientName || details.clientId;

  // The app usually listens on the visitor's own machine. If it has gone, the browser lands on a
  // connection error this page cannot see, so the way on stays on screen behind the redirect.
  if (handoff) {
    const approved = handoff.decision === "approve";
    return (
      <Card
        icon={approved ? "check" : "close"}
        title={approved ? "Access approved" : "Request cancelled"}
        lead={
          <>
            {approved ? null : "Nothing was shared. "}Returning you to <b>{client}</b>.
          </>
        }
        live
      >
        <p className="sh-consent-wait">
          <Spinner />
          Handing you back&hellip;
        </p>
        <div className="sh-consent-box">
          <h2>Still here after a few seconds?</h2>
          <p>
            The application needs to be running to receive this. Make sure it is still open, then use
            the link below.
          </p>
          <a className="sh-lnk" href={handoff.url}>
            Continue to {client}
          </a>
        </div>
      </Card>
    );
  }

  return (
    <Card
      icon="plug"
      kicker="Authorise an application"
      title={`${client} wants to access your Shorted data`}
      lead={
        userEmail && (
          <>
            Signed in as <b>{userEmail}</b>
          </>
        )
      }
    >
      <section className="sh-consent-part" aria-labelledby="consent-scopes">
        <h2 id="consent-scopes">It will be able to</h2>
        <ul className="sh-consent-scopes">
          {details.scopes.map((line) => (
            <li key={line.scope}>
              <Icon name="check" size={18} />
              <span>
                {line.description} <code>{line.scope}</code>
              </span>
            </li>
          ))}
        </ul>
        {scopeNotes(details.scopes.map(({ scope }) => scope)).map(({ warning, body }, index) =>
          warning ? (
            <p key={index} role="alert" className="sh-banner sh-banner--warn sh-consent-warn">
              <Icon name="shield" size={18} />
              <span>{body}</span>
            </p>
          ) : (
            <p key={index} className="sh-consent-fine">
              {body}
            </p>
          ),
        )}
      </section>

      {/* In full and never a link: it decides who receives the access. */}
      <section className="sh-consent-part" aria-labelledby="consent-destination">
        <h2 id="consent-destination">Access will be delivered to</h2>
        <p className="sh-consent-code">{details.redirectUri}</p>
        <p className="sh-consent-fine">
          Only approve if you recognise this address as belonging to the application you are
          connecting.
        </p>
      </section>

      {failure && <AuthError>{failure}</AuthError>}

      <div className="sh-consent-actions">
        <Button size="lg" className="sh-btn--mark" onClick={() => void decide("deny")} disabled={pending !== null}>
          {pending === "deny" && <Spinner />}
          {pending === "deny" ? "Cancelling…" : "Cancel"}
        </Button>
        <Button
          variant="primary"
          size="lg"
          className="sh-btn--mark"
          onClick={() => void decide("approve")}
          disabled={pending !== null}
        >
          {pending === "approve" && <Spinner />}
          {pending === "approve" ? "Authorising…" : "Approve"}
        </Button>
      </div>
    </Card>
  );
}

function Card({
  icon,
  kicker,
  title,
  lead,
  live,
  children,
}: {
  icon: IconName;
  kicker?: string;
  title: ReactNode;
  lead?: ReactNode;
  live?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="sh-card sh-consent-card">
      <div className="sh-consent-marks" aria-hidden>
        <IconTile name={icon} size="lg" />
        <span className="sh-itile sh-itile--lg sh-itile--neutral">
          <Logo size={30} />
        </span>
      </div>
      <header className="sh-consent-head" role={live ? "status" : undefined}>
        {kicker && <p className="sh-kicker">{kicker}</p>}
        <h1>{title}</h1>
        {lead && <p>{lead}</p>}
      </header>
      {children}
    </div>
  );
}
