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
  onCancel,
  onSave,
  onAdd,
}: {
  name: string;
  editing: boolean;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onEdit: () => void;
  onCancel: () => void;
  onSave: () => void;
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
              <Button onClick={onCancel}>Cancel</Button>
              <Button icon="plus" title="Add a widget (A)" onClick={onAdd}>
                Add widget
              </Button>
              <Button variant="primary" icon="check" title="Save (Cmd+S)" onClick={onSave}>
                Save layout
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
