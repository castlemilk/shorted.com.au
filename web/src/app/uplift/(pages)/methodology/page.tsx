import "~/styles/uplift/reading.css";
import { MethodologyBody, MethodologySchema } from "~/app/methodology/body";
import { metadata as current } from "~/app/methodology/page";
import { BreadcrumbStructuredData } from "~/@/components/seo/breadcrumbs";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { Article, ArticleText } from "~/@/components/uplift/reading/article";
import { withContents } from "~/@/components/uplift/reading/headings";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** `/methodology` in the uplift: the current page's wording. That one is app/methodology/page.tsx. */

export const metadata = withShareImage(current, { alt: "Shorted.com.au Methodology" });

export default function MethodologyPage() {
  const { body, contents } = withContents(MethodologyBody());
  return (
    <main id="content" className="sh-page sh-page--flat">
      <BreadcrumbStructuredData items={[{ label: "Methodology", href: "/methodology" }]} />
      <MethodologySchema />
      <Article
        contents={contents}
        head={
          <PageHead
            kicker="How the data works"
            title="Methodology"
            lead="How Shorted ingests, validates, and publishes short position data for ASX-listed securities. Updated 12 December 2026."
          />
        }
      >
        <ArticleText>{body}</ArticleText>
      </Article>
    </main>
  );
}
