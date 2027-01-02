"use client";

import dynamic from "next/dynamic";
import { FlowWait } from "../flow/flow-wait";

/** The accounts' chart. Its code comes after the page, whose first load carries none of it. */
export const StatementFlowLoader = dynamic(async () => (await import("./statement-flow")).StatementFlow, {
  ssr: false,
  loading: () => <FlowWait tall={720} />,
});
