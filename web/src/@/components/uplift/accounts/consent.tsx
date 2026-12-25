"use client";

import type { AuthorizationRequest, ConsentDescribeResult } from "~/app/oauth/authorize/actions";
import { useConsent } from "~/app/oauth/authorize/use-consent";
import { ConsentView } from "./consent-view";

/** The consent screen with the current page's decision and hand back to the app. */
export function Consent({
  request,
  described,
  userEmail,
}: {
  request: AuthorizationRequest;
  described: ConsentDescribeResult;
  userEmail: string | null;
}) {
  return <ConsentView described={described} userEmail={userEmail} {...useConsent(request)} />;
}
