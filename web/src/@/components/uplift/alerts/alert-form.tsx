"use client";

import { useId, type ReactNode } from "react";
import {
  conditionHelper,
  conditionUsesThreshold,
  thresholdUnit,
  type AlertCadence,
  type AlertCondition,
} from "~/app/alerts/alert-model";
import { QUICK_ALERT_PRESETS } from "~/app/alerts/alert-builder-model";
import type { useAlertBuilder } from "~/app/alerts/use-alert-builder";
import { CONDITION_OPTIONS, LEVELS, alertSentence } from "~/@/lib/uplift/alert-copy";
import { cx } from "../format";
import type { IconName } from "../icons";
import { Panel, PresetRow, RangeField } from "../page/tool";
import { Button, ButtonLink, Icon, TextLink } from "../primitives";

/** The quick presets in the uplift's words. The rules are `QUICK_ALERT_PRESETS`' own. */
const PRESET_COPY: Record<string, { title: string; body: string; icon: IconName }> = {
  "squeeze-surge": { title: "Squeeze surge", body: "Up 1.5 points or more in a report", icon: "squeeze" },
  "heavy-short": { title: "Heavily shorted", body: "Goes above 10% short", icon: "short-interest" },
  "director-3y": { title: "Director trade", body: "A director buys or sells, Appendix 3Y", icon: "user" },
  "substantial-604": { title: "Substantial holder", body: "Form 603, 604 or 605 is lodged", icon: "holders" },
  "capital-raising": {
    title: "Capital raising",
    body: "Placement, SPP, entitlement offer or 3B",
    icon: "dollar",
  },
  "gross-short-t1": {
    title: "Daily short sales",
    body: "Gross shorts of 1% of the company or more, a day later",
    icon: "bars-down",
  },
  "cash-runway-2q": {
    title: "Cash runway",
    body: "Funding for two quarters or less, 4C or 5B",
    icon: "clock",
  },
  "sector-top10": { title: "Top ten entry", body: "A company new to its industry’s top ten", icon: "star" },
};
const PRESETS = QUICK_ALERT_PRESETS.map(({ id, label, detail }) => ({
  key: id,
  ...(PRESET_COPY[id] ?? { title: label, body: detail }),
}));

/** Sets up one alert: what to watch, what to wait for, and how often to look. */
export function AlertForm({
  builder,
  industryNames,
  verify,
}: {
  builder: ReturnType<typeof useAlertBuilder>;
  industryNames: readonly string[];
  /** The way to verify the account's address, shown where an alert would not be emailed. */
  verify?: ReactNode;
}) {
  const id = useId();
  const { scope, condition, threshold, cadence, target, draft, unverifiedEmail } = builder;
  const active =
    QUICK_ALERT_PRESETS.find(
      (preset) =>
        preset.scope === scope &&
        preset.condition === condition &&
        preset.cadence === cadence &&
        (!conditionUsesThreshold(condition) || Number(preset.threshold) === Number(threshold)),
    )?.id ?? null;
  const level = LEVELS[condition];

  return (
    <div className="sh-mon-new">
      <PresetRow
        label="Start from a preset"
        items={PRESETS}
        active={active}
        onChange={(key) => {
          const preset = QUICK_ALERT_PRESETS.find((item) => item.id === key);
          if (!preset) return;
          builder.setScope(preset.scope);
          builder.setCondition(preset.condition);
          builder.setThreshold(preset.threshold);
          builder.setCadence(preset.cadence);
        }}
      />
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void builder.handleSave();
        }}
      >
        <Panel title="New alert" hint="A Premium feature">
          <div className="sh-mon-choice" role="group" aria-label="What to watch">
            <Choice
              on={scope === "stock"}
              title="One stock"
              body="Follow a single ASX code"
              onClick={() => {
                builder.setScope("stock");
                if (condition === "new-top-ten-entry") builder.setCondition("short-interest-above");
              }}
            />
            <Choice
              on={scope === "industry"}
              title="An industry"
              body="Every company in it"
              onClick={() => {
                builder.setScope("industry");
                if (condition === "short-interest-above") builder.setCondition("new-top-ten-entry");
              }}
            />
          </div>

          <div className="sh-mon-fields">
            {scope === "industry" ? (
              <div className="sh-field">
                <label className="sh-field-label" htmlFor={`${id}-industry`}>
                  Industry
                </label>
                <input
                  id={`${id}-industry`}
                  className="sh-input"
                  list={`${id}-industries`}
                  autoComplete="off"
                  value={builder.industry}
                  onChange={(event) => builder.setIndustry(event.currentTarget.value)}
                />
                <datalist id={`${id}-industries`}>
                  {industryNames.map((name) => (
                    <option key={name} value={name} />
                  ))}
                </datalist>
              </div>
            ) : (
              <div className="sh-field">
                <label className="sh-field-label" htmlFor={`${id}-code`}>
                  ASX code
                </label>
                <input
                  id={`${id}-code`}
                  className="sh-input sh-mon-code"
                  placeholder="BHP"
                  autoComplete="off"
                  spellCheck={false}
                  value={builder.stockCode}
                  onChange={(event) => builder.setStockCode(event.currentTarget.value)}
                />
              </div>
            )}
            <div className="sh-field">
              <label className="sh-field-label" htmlFor={`${id}-when`}>
                Tell me when
              </label>
              <select
                id={`${id}-when`}
                className="sh-input"
                aria-describedby={`${id}-when-help`}
                value={condition}
                onChange={(event) => builder.setCondition(event.currentTarget.value as AlertCondition)}
              >
                {CONDITION_OPTIONS.filter(({ industryOnly }) => !industryOnly || scope === "industry").map(
                  ({ value, label }) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ),
                )}
              </select>
              <p id={`${id}-when-help`} className="sh-field-hint">
                {conditionHelper(scope, condition)}
                {condition === "short-interest-above" &&
                  " It fires on the next crossing, not on the current level."}
              </p>
            </div>
            <div className="sh-field">
              <label className="sh-field-label" htmlFor={`${id}-often`}>
                How often
              </label>
              <select
                id={`${id}-often`}
                className="sh-input"
                aria-describedby={`${id}-often-help`}
                value={cadence}
                onChange={(event) => builder.setCadence(event.currentTarget.value as AlertCadence)}
              >
                <option value="Daily">Daily</option>
                <option value="Weekly">Weekly</option>
              </select>
              <p id={`${id}-often-help`} className="sh-field-hint">
                {cadence === "Weekly"
                  ? "Once a week, comparing the week’s last report with the last one of the week before."
                  : "After each new ASIC report."}
              </p>
            </div>
          </div>

          {level && (
            <RangeField
              key={condition}
              label="Level"
              value={Number(threshold)}
              min={0}
              max={level.max}
              step={level.step}
              unit={thresholdUnit(condition)}
              onChange={(value) => builder.setThreshold(String(value))}
            />
          )}

          <p className="sh-mon-summary">
            {alertSentence({ scope, target, condition, threshold, cadence })}
          </p>

          {unverifiedEmail && (
            <div className="sh-banner sh-banner--warn" role="note">
              <Icon name="info" />
              <div>
                <p className="sh-banner-title">Verify your email to get alerts by email</p>
                <p className="sh-banner-body">
                  Alerts are saved but not emailed until you verify {unverifiedEmail}.
                </p>
                {verify}
              </div>
            </div>
          )}

          <div className="sh-actions">
            <Button
              type="submit"
              variant="primary"
              icon="alert"
              disabled={!builder.canCreate || builder.saving}
            >
              {builder.saving ? "Saving" : "Save alert"}
            </Button>
            <ButtonLink href="/portfolio" variant="ghost">
              Watch a whole portfolio
            </ButtonLink>
            <ButtonLink href="/pulse/divergence" variant="ghost">
              Director and holder filings
            </ButtonLink>
          </div>
          {!builder.canCreate && (
            <p className="sh-field-hint">
              Choose {scope === "industry" ? "an industry" : "an ASX code"}, set the trigger, then save the
              alert.
            </p>
          )}

          {builder.saveError && (
            <div className="sh-banner sh-banner--coral" role="alert">
              <Icon name="info" />
              <div>
                <p className="sh-banner-title">The alert was not saved</p>
                <p className="sh-banner-body">{builder.saveError}</p>
              </div>
            </div>
          )}
          {draft && !builder.saveError && (
            <div className="sh-banner" role="status">
              <Icon name="check" />
              <div>
                <p className="sh-banner-title">
                  {draft.scope === "industry" ? "Industry" : "Stock"} alert saved
                </p>
                <p className="sh-banner-body">{alertSentence(draft)}</p>
                {builder.savedWithoutEmail && (
                  <p className="sh-banner-body">
                    It is not emailed until you verify {unverifiedEmail ?? "your email address"}.
                  </p>
                )}
                <p className="sh-banner-body">
                  <TextLink
                    href={
                      draft.scope === "industry"
                        ? `/industry-intelligence?industry=${draft.target.toLowerCase().replace(/\s+/g, "-")}`
                        : `/shorts/${draft.target}`
                    }
                  >
                    Review the source data
                  </TextLink>
                </p>
                {builder.savedWithoutEmail && !unverifiedEmail && verify}
              </div>
            </div>
          )}
        </Panel>
      </form>
    </div>
  );
}

function Choice({
  on,
  title,
  body,
  onClick,
}: {
  on: boolean;
  title: string;
  body: string;
  onClick: () => void;
}) {
  return (
    <button type="button" className={cx(on && "is-active")} aria-pressed={on} onClick={onClick}>
      <b>{title}</b>
      <span>{body}</span>
    </button>
  );
}
