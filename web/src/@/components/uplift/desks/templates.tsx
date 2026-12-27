"use client";

import dynamic from "next/dynamic";
import { DashboardVariablesBar } from "~/@/components/dashboard/dashboard-variables-bar";
import type { DashboardTemplate } from "~/@/lib/dashboard-templates";
import { countClone, useTemplates } from "~/app/templates/use-templates";
import { cx } from "../format";
import { DashboardWait } from "../ideas/dashboard-frame";
import { Button, ButtonLink, Icon, Section } from "../primitives";
import { RangePicker } from "../range-picker";

const DashboardGrid = dynamic(
  () => import("~/@/components/dashboard/dashboard-grid").then((m) => m.DashboardGrid),
  { ssr: false, loading: () => <DashboardWait>Loading the dashboard</DashboardWait> },
);

/** Pick a template, see it live, make it yours. The rules are /templates' own. */
export function Templates({ templates }: { templates: readonly DashboardTemplate[] }) {
  const {
    selected,
    variables,
    setVariables,
    sharedDashboard,
    categoryFilter,
    setCategoryFilter,
    copiedShareLink,
    communityDesks,
    upvotedIds,
    handleUpvoteCommunityDesk,
    handlePreviewCommunityDesk,
    categories,
    filteredTemplates,
    handleSelectTemplate,
    activeName,
    activeDescription,
    activeWidgets,
    handleTryWidgetSettings,
    cloneHref,
    handleCopyDeskShareLink,
  } = useTemplates(templates);

  return (
    <>
      <section className="sh-section" aria-label="Templates">
        <div>
          <RangePicker
            label="Filter dashboard templates by category"
            options={categories.map((category) => ({ value: category, label: category }))}
            value={categoryFilter}
            onChange={setCategoryFilter}
          />
        </div>
        <div className="sh-t2-picks">
          {filteredTemplates.map((template) => {
            const on = !sharedDashboard && template.id === selected.id;
            return (
              <button
                key={template.id}
                id={template.id}
                type="button"
                className={cx("sh-preset", on && "is-active")}
                aria-pressed={on}
                onClick={() => handleSelectTemplate(template)}
              >
                <span className="sh-preset-text">
                  <b>{template.name}</b>
                  <span>{template.tagline}</span>
                  <span className="sh-t2-pick-meta">
                    {template.category}, {template.widgets.length} panels
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </section>

      <section className="sh-section" aria-labelledby="template-name">
        <div className="sh-section-head">
          <div>
            {sharedDashboard && (
              <p>
                <span className="sh-badge sh-badge--neutral">Shared dashboard, read only</span>
              </p>
            )}
            <h2 id="template-name">{activeName}</h2>
            <p className="sh-section-sub">{activeDescription}</p>
          </div>
          <div className="sh-actions">
            {sharedDashboard && (
              <Button variant="ghost" icon="close" onClick={() => handleSelectTemplate(selected)}>
                Clear shared
              </Button>
            )}
            <Button
              icon={copiedShareLink ? "check" : "share"}
              onClick={() => void handleCopyDeskShareLink()}
            >
              {copiedShareLink ? "Link copied" : "Share desk"}
            </Button>
            <ButtonLink href={cloneHref} variant="primary" icon="copy">
              Clone to my dashboard
            </ButtonLink>
          </div>
        </div>
        <div className="sh-kept sh-dash">
          <DashboardVariablesBar
            className="sh-dash-vars"
            variables={variables}
            onChange={setVariables}
            showTemplatesLink={false}
            exportableDashboard={{
              name: activeName,
              description: activeDescription,
              variables,
              widgets: activeWidgets,
            }}
          />
          <DashboardGrid
            widgets={activeWidgets}
            variables={variables}
            isEditMode={false}
            onLayoutChange={() => undefined}
            onRemoveWidget={() => undefined}
            onUpdateWidgetSettings={handleTryWidgetSettings}
          />
        </div>
      </section>

      <Section
        id="community-desks-heading"
        title="Desks from the community"
        sub="Read-only ASX research boards published by Shorted members. Preview any desk live above or clone it straight into your workspace."
        action={{ href: "/dashboards", label: "Build and publish your desk" }}
      >
        {communityDesks.length === 0 ? (
          <p className="sh-dnote">
            <span>
              No community desks published yet. Customize any starter workspace in{" "}
              <b className="sh-dnote-title">/dashboards</b> and click{" "}
              <b className="sh-dnote-title">Publish to Community</b> to feature your ASX setup here.
            </span>
          </p>
        ) : (
          <ul className="sh-t2-tiles">
            {communityDesks.map((desk) => (
              <li key={desk.id}>
                <h3>{desk.name}</h3>
                {desk.description && <p>{desk.description}</p>}
                <p>
                  {desk.category}, {desk.widgetCount} panels, by {desk.authorAlias}
                </p>
                <div className="sh-t2-tile-foot">
                  <button
                    type="button"
                    className={cx("sh-btn sh-btn--sm", upvotedIds[desk.id] ? "sh-btn--secondary" : "sh-btn--ghost")}
                    aria-label={`Upvote ${desk.name}, ${desk.upvotes} so far`}
                    aria-pressed={Boolean(upvotedIds[desk.id])}
                    onClick={() => void handleUpvoteCommunityDesk(desk.id)}
                  >
                    <Icon name="trend-up" size={16} />
                    <span className="sh-num">{desk.upvotes}</span>
                  </button>
                  <span className="sh-actions">
                    <Button size="sm" onClick={() => handlePreviewCommunityDesk(desk)}>
                      Preview
                    </Button>
                    <ButtonLink
                      size="sm"
                      variant="primary"
                      href={`/dashboards?share=${encodeURIComponent(desk.shareToken)}`}
                      onClick={() => countClone(desk.id)}
                    >
                      Clone
                    </ButtonLink>
                  </span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </>
  );
}
