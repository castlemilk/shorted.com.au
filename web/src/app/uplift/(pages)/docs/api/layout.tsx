import type { ReactNode } from "react";
import "~/styles/uplift/kept-page.css";
import "~/styles/uplift/tools2.css";
import { toApiNavGroups, toApiSearchEndpoint } from "~/@/components/docs/api-nav";
import { DocsFrame } from "~/@/components/uplift/docs/docs-frame";
import { parseOpenAPISpec } from "~/lib/openapi/parser";

/** The API reference's side menu and search, as app/docs/api/layout.tsx. */
export default async function ApiDocsLayout({ children }: { children: ReactNode }) {
  const spec = await parseOpenAPISpec();
  return (
    <DocsFrame
      groups={toApiNavGroups(spec.groups)}
      endpoints={spec.endpoints.map(toApiSearchEndpoint)}
    >
      {children}
    </DocsFrame>
  );
}
