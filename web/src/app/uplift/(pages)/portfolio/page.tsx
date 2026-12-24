import "~/styles/uplift/ideas.css";
import { Portfolio } from "~/@/components/uplift/ideas/portfolio";

/** `/portfolio` in the uplift. The current one is app/portfolio/page.tsx. */
export { metadata } from "~/app/portfolio/layout";

export default function PortfolioPage() {
  return (
    <main id="content" className="sh-page sh-page--flat">
      <Portfolio />
    </main>
  );
}
