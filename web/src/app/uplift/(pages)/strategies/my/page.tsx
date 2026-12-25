import "~/styles/uplift/kept-page.css";
import "~/styles/uplift/tools2.css";
import { MyStrategiesIsland } from "~/app/strategies/my/my-strategies-island";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { ButtonLink } from "~/@/components/uplift/primitives";

/** `/strategies/my` in the uplift. The list, its sign-in and its empty state are the current page's. */
export { metadata } from "~/app/strategies/my/page";

export default function MyStrategiesPage() {
  return (
    <main id="content" className="sh-page sh-page--flat">
      <PageHead
        crumbs={[{ label: "Strategies", href: "/strategies" }, { label: "My strategies" }]}
        title="My strategies"
        lead="The strategies you have saved, with how many stocks meet their rules today."
        actions={
          <ButtonLink href="/strategies/compare" icon="compare">
            Compare
          </ButtonLink>
        }
      />
      <div className="sh-kept sh-keptpage sh-t2-kept sh-t2-island">
        <MyStrategiesIsland />
      </div>
    </main>
  );
}
