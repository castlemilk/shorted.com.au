"use client";

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "~/@/components/ui/card";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "~/@/components/ui/accordion";
import { Badge } from "~/@/components/ui/badge";
import { cn } from "~/@/lib/utils";
import type { CompanyInsightsData } from "./company-insights-data";
import { KeyPeopleList } from "./key-people";
import {
  Building2,
  History,
  TrendingUp,
  TriangleAlert,
  Newspaper,
  Users,
} from "lucide-react";

interface CompanyInsightsCardProps {
  /**
   * Only the fields the card reads (pickCompanyInsights): the enriched
   * record's financial_statements JSONB must not cross into this client
   * component's props.
   */
  data: CompanyInsightsData;
  /**
   * The company's display name, as the page's header spells it ("BHP Group").
   * The record's own `company_name` is the backend's title-casing of the ASIC
   * name, which lower-cases a ticker acronym ("Bhp Group"), so a caller that
   * has the cleaned name passes it. Without one the card falls back to the
   * record's.
   */
  companyName?: string;
}

interface SectionDef {
  value: string;
  label: string;
  icon: React.ReactNode;
  count?: number;
  content: React.ReactNode;
}

/**
 * Consolidated company research card: the enhanced summary, then one fact per
 * section, with progressive disclosure via accordion instead of six stacked
 * cards. Renders on the Company tab; the Financials tab lists the company's
 * filings instead of repeating this content.
 *
 * The summary is a plain paragraph at the top of the card, not an accordion
 * item (the Overview's About card clamps the description to three lines and
 * links here for the rest). Every accordion section starts closed, and the
 * Accordion must keep it that way. An item the server sends open animates in
 * (`animate-accordion-down`, 0.2s) from zero height to
 * `--radix-accordion-content-height`, which Radix sets only in the browser,
 * once it has hydrated. Until then the end of the animation has no value: the
 * item sits at zero height, then jumps to its full height about 100ms after
 * the first paint, and the rows beneath it move with it (84px on this tab, a
 * layout shift of 0.136 on desktop). So no `defaultValue` here, and nothing
 * else that renders open.
 */
export function CompanyInsightsCard({
  data,
  companyName,
}: CompanyInsightsCardProps) {
  const subject = companyName ?? data.company_name;
  const validPeople = data.key_people?.filter((p) => p.name?.trim()) ?? [];

  const sections: SectionDef[] = [];

  if (data.company_history) {
    sections.push({
      value: "history",
      label: "History",
      icon: <History className="h-4 w-4 text-muted-foreground" />,
      content: (
        <p className="text-sm text-muted-foreground leading-relaxed">
          {data.company_history}
        </p>
      ),
    });
  }

  if (data.competitive_advantages) {
    sections.push({
      value: "advantages",
      label: "Competitive advantages",
      icon: (
        <TrendingUp className="h-4 w-4 text-lime-700 dark:text-lime-300 uplift:text-gain" />
      ),
      content: (
        <p className="text-sm text-muted-foreground leading-relaxed">
          {data.competitive_advantages}
        </p>
      ),
    });
  }

  if (data.risk_factors && data.risk_factors.length > 0) {
    sections.push({
      value: "risks",
      label: "Risk factors",
      icon: (
        <TriangleAlert className="h-4 w-4 text-amber-600 dark:text-amber-400 uplift:text-warn" />
      ),
      count: data.risk_factors.length,
      content: (
        <ul className="space-y-2">
          {data.risk_factors.map((risk, index) => (
            <li
              key={index}
              className="text-sm text-muted-foreground flex items-start"
            >
              <span className="mr-2 text-amber-600 dark:text-amber-400 uplift:text-warn">•</span>
              <span>{risk}</span>
            </li>
          ))}
        </ul>
      ),
    });
  }

  if (data.recent_developments) {
    sections.push({
      value: "developments",
      label: "Recent developments",
      icon: <Newspaper className="h-4 w-4 text-primary" />,
      content: (
        <div className="space-y-2">
          <p className="text-xs text-muted-foreground">Last 6 months</p>
          <p className="text-sm text-muted-foreground leading-relaxed">
            {data.recent_developments}
          </p>
        </div>
      ),
    });
  }

  if (validPeople.length > 0) {
    sections.push({
      value: "people",
      label: "Key people",
      icon: <Users className="h-4 w-4 text-muted-foreground" />,
      count: validPeople.length,
      content: <KeyPeopleList people={validPeople} />,
    });
  }

  const hasTags = Boolean(data.tags && data.tags.length > 0);
  const hasSummary = Boolean(data.enhanced_summary);

  if (!hasTags && !hasSummary && sections.length === 0) {
    return null;
  }

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-lg flex items-center gap-2">
          <Building2 className="h-5 w-5" />
          Company
        </CardTitle>
        <CardDescription>
          AI-generated research profile
          {subject ? ` of ${subject}` : ""}
        </CardDescription>
        {hasTags && (
          <div className="flex flex-wrap gap-1.5 pt-2">
            {data.tags.map((tag) => (
              <Badge key={tag} variant="secondary" className="text-xs">
                {tag}
              </Badge>
            ))}
          </div>
        )}
      </CardHeader>
      {(hasSummary || sections.length > 0) && (
        <CardContent className="pt-0">
          {hasSummary && (
            <p
              className={cn(
                "text-sm text-muted-foreground leading-relaxed",
                // The rule an accordion item draws under itself, kept when
                // sections follow and left off when the summary ends the card.
                sections.length > 0 && "border-b pb-4",
              )}
            >
              {data.enhanced_summary}
            </p>
          )}
          {sections.length > 0 && (
            <Accordion type="multiple">
              {sections.map((section, index) => (
                <AccordionItem
                  key={section.value}
                  value={section.value}
                  className={index === sections.length - 1 ? "border-b-0" : ""}
                >
                  <AccordionTrigger className="py-3 text-sm hover:no-underline [&>svg]:text-muted-foreground">
                    <span className="flex items-center gap-2 text-left">
                      {section.icon}
                      {section.label}
                      {section.count !== undefined && (
                        <span className="text-xs text-muted-foreground tabular-nums font-normal">
                          {section.count}
                        </span>
                      )}
                    </span>
                  </AccordionTrigger>
                  <AccordionContent>{section.content}</AccordionContent>
                </AccordionItem>
              ))}
            </Accordion>
          )}
        </CardContent>
      )}
    </Card>
  );
}
