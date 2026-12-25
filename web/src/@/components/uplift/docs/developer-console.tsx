"use client";

import dynamic from "next/dynamic";
import { useSession } from "next-auth/react";

const Waiting = () => (
  <div className="sh-t2-wait" role="status" aria-busy="true">
    <span className="sh-visually-hidden">Loading your console</span>
  </div>
);

const ApiKeyManager = dynamic(
  () => import("~/@/components/api-key-manager").then((m) => m.ApiKeyManager),
  { ssr: false, loading: Waiting },
);

/** The current site's token manager, for a signed-in visitor only, exactly as it shows there. */
export function DeveloperConsole() {
  const { data: session, status } = useSession();
  if (status === "loading" || !session) return <Waiting />;
  return (
    <div className="sh-kept sh-keptpage sh-t2-kept">
      <ApiKeyManager />
    </div>
  );
}
