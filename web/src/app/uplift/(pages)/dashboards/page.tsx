import "~/styles/uplift/ideas.css";
import { Dashboards } from "~/@/components/uplift/ideas/dashboards";

/** `/dashboards` in the uplift. The current one is app/dashboards/page.tsx. */
export { metadata } from "~/app/dashboards/layout";

export default function DashboardsPage() {
  return (
    <main id="content" className="sh-page sh-page--flat sh-page--desk">
      <Dashboards />
    </main>
  );
}
