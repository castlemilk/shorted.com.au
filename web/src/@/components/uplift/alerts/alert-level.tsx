"use client";

import { useRef, type KeyboardEvent, type PointerEvent } from "react";
import {
  LEVEL_LEAST,
  LEVEL_MOST,
  LEVEL_STEP,
  biggestJump,
  crossings,
  levelSentence,
  monthOf,
  toLevel,
  weekly,
  type LevelPoint,
} from "~/@/lib/uplift/alert-levels";
import { alertPicture } from "~/@/lib/uplift/alert-pictures";
import { cx } from "../format";
import { GoButton, Say, Switch, reasonOf } from "./parts";
import type { AlertSetup } from "./use-alert-setup";

/** How high, in the words of the last six months: a figure, what it would have done, and the line. */
export function AlertLevel({ setup }: { setup: AlertSetup }) {
  const { watch, history, level, setLevel, levelKnown, cadence } = setup;
  if (!watch) return null;
  const on = setup.wants("short-interest-above");
  // A weekly alert compares weeks, so it would have gone off on other days.
  const points = cadence === "Weekly" ? weekly(history.points) : history.points;
  const { editing } = setup;
  const says =
    !editing && setup.isOn("short-interest-above")
      ? "This one is on already."
      : levelSentence(points, level);

  return (
    <section className={cx("sh-al-tile sh-al-level", editing && "is-wide")} aria-labelledby="alert-level" data-off={!on || undefined}>
      <div className="sh-al-head">
        <h2 id="alert-level">Tell me when it goes above</h2>
        {!editing && (
          <Switch on={on} label="Tell me when it goes above this" onChange={() => setup.toggle("short-interest-above")} />
        )}
      </div>
      <div className="sh-al-num">
        <p>
          {levelKnown ? (
            <>
              {level}
              <i>%</i>
            </>
          ) : (
            <span className="sh-al-wait" />
          )}
        </p>
        <span>
          <Step label="Lower" disabled={level <= LEVEL_LEAST} onClick={() => setLevel(level - LEVEL_STEP)} />
          <Step label="Higher" up disabled={level >= LEVEL_MOST} onClick={() => setLevel(level + LEVEL_STEP)} />
        </span>
      </div>
      <p className="sh-al-means">{levelKnown && says}</p>
      {history.points.length > 1 ? (
        <LevelChart
          points={points.length > 1 ? points : history.points}
          level={level}
          name={watch.name}
          picture={alertPicture(watch.industry)}
          onLevel={setLevel}
          says={says}
        />
      ) : history.waiting ? (
        <div className="sh-al-chart is-waiting" role="status" aria-label="Loading the last six months" />
      ) : (
        <div className="sh-al-flat">
          <span>{history.failed ? "The chart didn’t load." : "There isn’t enough history for a chart."}</span>
          {history.failed && (
            <button type="button" className="sh-al-link" onClick={history.retry}>
              Try again
            </button>
          )}
        </div>
      )}
    </section>
  );
}

function Step({
  label,
  up,
  disabled,
  onClick,
}: {
  label: string;
  up?: boolean;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button type="button" aria-label={label} aria-disabled={disabled || undefined} onClick={() => !disabled && onClick()}>
      <svg width={20} height={20} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={2.25} strokeLinecap="round" aria-hidden>
        <path d={up ? "M4 10H16M10 4V16" : "M4 10H16"} />
      </svg>
    </button>
  );
}

/** The line, with the level across it to drag. The industry's landscape lies under the line. */
export function LevelChart({
  points,
  level,
  name,
  picture,
  onLevel,
  says,
}: {
  points: readonly LevelPoint[];
  level: number;
  name: string;
  picture: string | null;
  onLevel: (level: number) => void;
  /** What the level means, for a reader who hears it. */
  says: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const values = points.map(({ value }) => value);
  // The frame holds still while the level moves. A level outside it waits at the edge.
  const high = Math.max(...values);
  const low = Math.min(...values);
  const room = Math.max(1, (high - low) * 0.3);
  const top = high + room;
  const bottom = Math.max(0, low - room);
  const start = Date.parse(points[0]!.date);
  const span = Date.parse(points.at(-1)!.date) - start || 1;
  const x = (date: string) => ((Date.parse(date) - start) / span) * 100;
  const y = (value: number) => ((top - value) / (top - bottom)) * 100;
  const at = (value: number) => `${value.toFixed(2)}%`;
  const line = points.map(({ date, value }) => [x(date), y(value)] as const);
  const across = Math.min(96, Math.max(4, y(level)));

  // The first report of each month, where there is room for its name.
  const months = points.filter(
    ({ date }, index) => index > 0 && monthOf(date) !== monthOf(points[index - 1]!.date) && x(date) < 94,
  );

  const follow = (event: PointerEvent) => {
    const frame = box.current?.getBoundingClientRect();
    if (!frame?.height) return;
    const share = (event.clientY - frame.top) / frame.height;
    onLevel(toLevel(top - share * (top - bottom)));
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const step = {
      ArrowUp: LEVEL_STEP,
      ArrowRight: LEVEL_STEP,
      ArrowDown: -LEVEL_STEP,
      ArrowLeft: -LEVEL_STEP,
      PageUp: 2,
      PageDown: -2,
    }[event.key];
    if (step === undefined) return;
    event.preventDefault();
    onLevel(toLevel(level + step));
  };

  return (
    <div className="sh-al-chart">
      <div className="sh-al-frame" ref={box}>
        {picture && (
          <div
            className="sh-al-ground"
            style={{
              backgroundImage: `url(${picture})`,
              clipPath: `polygon(${line.map(([left, down]) => `${at(left)} ${at(down)}`).join(",")},100% 100%,0 100%)`,
            }}
          />
        )}
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
          <path
            d={`M${line.map(([left, down]) => `${left.toFixed(2)} ${down.toFixed(2)}`).join("L")}`}
            fill="none"
            stroke="currentColor"
            strokeWidth={2.5}
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
        {crossings(points, level).map(({ date, value }) => (
          <i key={date} className="sh-al-dot" style={{ left: at(x(date)), top: at(y(value)) }} />
        ))}
        <div
          className="sh-al-line"
          role="slider"
          tabIndex={0}
          aria-label={`Level for ${name}`}
          aria-orientation="vertical"
          aria-valuemin={LEVEL_LEAST}
          aria-valuemax={LEVEL_MOST}
          aria-valuenow={level}
          aria-valuetext={`${level}%. ${says}`}
          style={{ top: at(across) }}
          onKeyDown={onKeyDown}
          onPointerDown={(event) => {
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerMove={(event) => {
            if (event.currentTarget.hasPointerCapture(event.pointerId)) follow(event);
          }}
        >
          <b>{level}%</b>
        </div>
      </div>
      <div className="sh-al-months" aria-hidden>
        {months.map(({ date }) => (
          <span key={date} style={{ left: at(x(date)) }}>
            {monthOf(date).slice(0, 3)}
          </span>
        ))}
      </div>
    </div>
  );
}

/** What a changed level is saved with. The alert stays on, or paused, as it was. */
export function SaveLevel({ setup }: { setup: AlertSetup }) {
  const { editing, problem, saving, level } = setup;
  if (!editing) return null;
  return (
    <section className="sh-al-tile sh-al-save" aria-label="Save the level">
      {problem && (
        <Say
          alert
          title={problem.reason === "exists" ? "You’re already watching this." : "That didn’t save. Nothing has changed."}
        >
          {problem.reason === "exists"
            ? `Another of your alerts is on ${level}%.`
            : (reasonOf(problem.error) ?? "It still has its old level.")}
        </Say>
      )}
      <div className="sh-al-acts">
        <GoButton busy={saving > 0} disabled={level === editing.threshold} onClick={() => void setup.saveLevel()}>
          {saving > 0 ? "Saving" : level === editing.threshold ? `It’s on ${level}% now` : "Save changes"}
        </GoButton>
        <button type="button" className="sh-al-link" onClick={setup.leave}>
          Leave it as it is
        </button>
      </div>
    </section>
  );
}

/** What the "jumps" choice says under its name: whether it would ever have gone off. */
export function jumpDetail(points: readonly LevelPoint[], cadence: string): string {
  const first = points[0];
  const jump = biggestJump(cadence === "Weekly" ? weekly(points) : points);
  return first && jump !== null ? `Its biggest jump since ${monthOf(first.date)} was ${jump}` : "";
}
