"use client";

import dynamic from "next/dynamic";
import { FlowWait } from "../flow/flow-wait";

/** The register's chart. Its code comes after the page, whose first load carries none of it. */
export const RegisterFlowLoader = dynamic(async () => (await import("./register-flow")).RegisterFlow, {
  ssr: false,
  loading: () => <FlowWait tall={700} />,
});
