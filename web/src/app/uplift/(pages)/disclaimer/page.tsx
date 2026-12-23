import "~/styles/uplift/reading.css";
import { DisclaimerBody, DisclaimerSchema } from "~/app/disclaimer/body";
import { BreadcrumbStructuredData } from "~/@/components/seo/breadcrumbs";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { Article, ArticleText } from "~/@/components/uplift/reading/article";
import { withContents } from "~/@/components/uplift/reading/headings";
import { LegalLinks } from "~/@/components/uplift/reading/legal";

/** `/disclaimer` in the uplift: the current page's wording. That one is app/disclaimer/page.tsx. */
export { metadata } from "~/app/disclaimer/page";

export default function DisclaimerPage() {
  const { body, contents } = withContents(DisclaimerBody());
  return (
    <main id="content" className="sh-page sh-page--flat">
      <BreadcrumbStructuredData items={[{ label: "Disclaimer", href: "/disclaimer" }]} />
      <DisclaimerSchema />
      <Article
        contents={contents}
        aside={<LegalLinks page="/disclaimer" />}
        head={
          <PageHead
            kicker="Legal"
            title="Disclaimer"
            lead="Please read before relying on anything published on this site. Last updated 22 April 2026."
          />
        }
      >
        <ArticleText>{body}</ArticleText>
      </Article>
    </main>
  );
}
