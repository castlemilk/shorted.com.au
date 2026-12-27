"use client";

import type { ReactNode } from "react";
import { PageHead } from "../page/page-head";
import { Button, IconTile } from "../primitives";

/** A dashboard's name, and what can be done to its layout. */
export function DashboardHead({
  name,
  editing,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onEdit,
  onDone,
  onAdd,
}: {
  name: string;
  editing: boolean;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onEdit: () => void;
  /** Leaves editing. Every change is already saved, or about to be. */
  onDone: () => void;
  onAdd: () => void;
}) {
  return (
    <PageHead
      kicker="Workspace"
      title={name}
      lead="Your own view of the short book. Changes save themselves."
      actions={
        <>
          {editing ? (
            <>
              <Button variant="ghost" disabled={!canUndo} title="Undo (Cmd+Z)" onClick={onUndo}>
                Undo
              </Button>
              <Button variant="ghost" disabled={!canRedo} title="Redo (Cmd+Shift+Z)" onClick={onRedo}>
                Redo
              </Button>
              <Button icon="plus" title="Add a widget (A)" onClick={onAdd}>
                Add widget
              </Button>
              <Button variant="primary" icon="check" title="Finish editing (E)" onClick={onDone}>
                Done
              </Button>
            </>
          ) : (
            <>
              <Button icon="settings" title="Edit the layout (E)" onClick={onEdit}>
                Edit
              </Button>
              <Button variant="primary" icon="plus" onClick={onAdd}>
                Add widget
              </Button>
            </>
          )}
        </>
      }
    />
  );
}

/** The visitor's dashboards could not be read. They are still there. */
export function DashboardFailed({ onRetry }: { onRetry: () => void }) {
  return (
    <>
      <PageHead kicker="Workspace" title="Dashboards" />
      <section className="sh-empty" role="alert">
        <IconTile name="grid" size="lg" tone="coral" />
        <h2>Your dashboards did not load</h2>
        <p>Nothing has changed in them. Try again in a moment.</p>
        <Button variant="primary" onClick={onRetry}>
          Try again
        </Button>
      </section>
    </>
  );
}

/** A dashboard with no widgets yet. */
export function DashboardEmpty({ onAdd }: { onAdd: () => void }) {
  return (
    <section className="sh-empty">
      <IconTile name="grid" size="lg" tone="coral" />
      <h2>This dashboard is empty</h2>
      <p>Add a chart, a list or a map, then drag and resize it to suit.</p>
      <Button variant="primary" icon="plus" onClick={onAdd}>
        Add your first widget
      </Button>
    </section>
  );
}

/** Two widgets' shapes, as the first dashboard has them. */
export function DashboardWait({ children }: { children?: ReactNode }) {
  return (
    <div className="sh-dash-wait" role="status" aria-busy="true">
      <span className="sh-visually-hidden">{children ?? "Loading your dashboard"}</span>
      <span className="sh-skel" />
      <span className="sh-skel" />
    </div>
  );
}
