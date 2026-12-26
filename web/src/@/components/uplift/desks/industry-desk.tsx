"use client";

import { IndustryIntelligenceClient } from "~/app/industry-intelligence/industry-intelligence-client";
import type { IndustryIntelligenceStory } from "~/@/lib/industry-intelligence";
import { PageHead } from "../page/page-head";

/** The industry workspace, its gate and its empty state included, under the uplift's heading. */
export function IndustryDesk({ stories }: { stories: IndustryIntelligenceStory[] }) {
  return (
    <div className="sh-kept sh-keptpage sh-t2-kept sh-industrydesk">
      <IndustryIntelligenceClient
        stories={stories}
        head={({ lead, actions }) => (
          <PageHead kicker="Industries" title="Industry intelligence" lead={lead} actions={actions} />
        )}
      />
    </div>
  );
}
