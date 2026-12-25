import type { Metadata } from "next";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { RowList } from "~/@/components/uplift/primitives";
import { siteConfig } from "~/@/config/site";

/** `/contact`, a page only the uplift has. The site has no message form, so it leads to the address. */
export const metadata: Metadata = {
  title: "Contact",
  description: "Report a figure that looks wrong, ask about the API or data licences, or reach Shorted for press.",
  alternates: { canonical: `${siteConfig.url}/contact` },
};

export const revalidate = 86400;

const SUPPORT = "support@shorted.com.au";

export default function ContactPage() {
  return (
    <main id="content" className="sh-page sh-page--flat">
      <PageHead
        kicker="Contact"
        title="Talk to us"
        lead={
          <>
            Write to{" "}
            <a className="sh-lnk" href={`mailto:${SUPPORT}`}>
              {SUPPORT}
            </a>{" "}
            with a question or a correction.
          </>
        }
      />
      <RowList
        label="What it is about"
        rows={[
          {
            key: "figure",
            title: "A figure looks wrong",
            href: `mailto:${SUPPORT}?subject=${encodeURIComponent("A figure looks wrong")}`,
            meta: "Tell us the stock and the date, so we can check it against the ASIC file.",
          },
          {
            key: "api",
            title: "API and data licences",
            href: "/docs/data-licence",
            meta: "How to get the data in bulk, and what covers it.",
          },
          {
            key: "press",
            title: "Press",
            href: "/press",
            meta: "Charts and figures you can quote.",
          },
        ]}
      />
    </main>
  );
}
