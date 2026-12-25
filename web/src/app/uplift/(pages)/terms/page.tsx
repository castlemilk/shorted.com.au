import "~/styles/uplift/reading.css";
import { TermsBody } from "~/app/terms/body";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { Article, ArticleText } from "~/@/components/uplift/reading/article";
import { withContents } from "~/@/components/uplift/reading/headings";
import { LegalLinks, LegalOwner } from "~/@/components/uplift/reading/legal";

/** `/terms` in the uplift: the current page's wording. That one is app/terms/page.tsx. */
export { metadata } from "~/app/terms/page";

export default function TermsPage() {
  const { body, contents } = withContents(TermsBody());
  return (
    <main id="content" className="sh-page sh-page--flat">
      <Article
        contents={contents}
        aside={<LegalLinks page="/terms" />}
        head={<PageHead kicker="Legal" title="Terms of Service" lead="Last updated: 13 December 2026" />}
      >
        <ArticleText>{body}</ArticleText>
        <LegalOwner />
      </Article>
    </main>
  );
}
