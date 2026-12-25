import "~/styles/uplift/reading.css";
import { PrivacyBody } from "~/app/privacy/body";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { Article, ArticleText } from "~/@/components/uplift/reading/article";
import { withContents } from "~/@/components/uplift/reading/headings";
import { LegalLinks, LegalOwner } from "~/@/components/uplift/reading/legal";

/** `/privacy` in the uplift: the current page's wording. That one is app/privacy/page.tsx. */
export { metadata } from "~/app/privacy/page";

export default function PrivacyPage() {
  const { body, contents } = withContents(PrivacyBody());
  return (
    <main id="content" className="sh-page sh-page--flat">
      <Article
        contents={contents}
        aside={<LegalLinks page="/privacy" />}
        head={<PageHead kicker="Legal" title="Privacy Policy" lead="Last updated: December 2026" />}
      >
        <ArticleText>{body}</ArticleText>
        <LegalOwner />
      </Article>
    </main>
  );
}
