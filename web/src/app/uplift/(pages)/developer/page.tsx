import "~/styles/uplift/kept-page.css";
import "~/styles/uplift/tools2.css";
import { DeveloperConsole } from "~/@/components/uplift/docs/developer-console";
import { DocsFrame } from "~/@/components/uplift/docs/docs-frame";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { ButtonLink, RowList, Section } from "~/@/components/uplift/primitives";
import { DOC_CLIENTS, DOC_PAGES } from "~/@/lib/uplift/docs";

/**
 * `/developer` in the uplift: the signed-in console. The current one is app/developer/page.tsx.
 * middleware.ts sends a signed-out visitor to sign in before either is reached.
 */
export default function DeveloperPage() {
  return (
    <DocsFrame>
      <PageHead
        kicker="Developers"
        title="Developer"
        lead="Manage your API tokens and view rate limit information."
        actions={
          <ButtonLink href="/docs/api" icon="docs">
            API reference
          </ButtonLink>
        }
      />
      <DeveloperConsole />
      <Section id="build" title="Build on shorted">
        <RowList
          label="Developer docs"
          rows={[
            ...DOC_PAGES.map(({ href, label, body }) => ({ key: href, title: label, href, meta: body })),
            {
              key: "clients",
              title: "Client guides",
              href: "/docs/api#client-guides",
              meta: `${DOC_CLIENTS.map(({ name }) => name).join(", ")}.`,
            },
          ]}
        />
      </Section>
    </DocsFrame>
  );
}
