"use client";

import dynamic from "next/dynamic";
import { DashboardChartLookProvider } from "~/@/components/dashboard/dashboard-chart-look-context";
import { DashboardSwitcher } from "~/@/components/dashboard/dashboard-switcher";
import { DashboardVariablesBar } from "~/@/components/dashboard/dashboard-variables-bar";
import { SaveStatusIndicator } from "~/@/components/dashboard/save-status-indicator";
import { useDashboards } from "~/app/dashboards/use-dashboards";
import { PageHead } from "../page/page-head";
import { DashboardEmpty, DashboardHead, DashboardWait } from "./dashboard-frame";

// The grid and its libraries are of no use until the dashboards have loaded, and the two
// panels until they are opened.
const DashboardGrid = dynamic(
  () => import("~/@/components/dashboard/dashboard-grid").then((m) => m.DashboardGrid),
  { ssr: false, loading: () => <DashboardWait /> },
);
const WidgetConfigDialog = dynamic(
  () => import("~/@/components/dashboard/widget-config-dialog").then((m) => m.WidgetConfigDialog),
  { ssr: false },
);
const WidgetPicker = dynamic(
  () => import("~/@/components/dashboard/widget-picker").then((m) => m.WidgetPicker),
  { ssr: false },
);

const ignoreLayout = () => undefined;

/**
 * The signed-in visitor's dashboards: the uplift's frame around the current page's grid,
 * widgets, menus and rules, which are used as they are.
 */
export function Dashboards() {
  const desk = useDashboards();
  const { currentDashboard: current, widgets, variables } = desk;

  if (!desk.ready) {
    return (
      <>
        <PageHead
          kicker="Workspace"
          title="Dashboards"
          lead="Your own view of the short book. Changes save themselves."
        />
        <DashboardWait />
      </>
    );
  }

  const save = () => {
    if (current) void desk.saveNow({ ...current, widgets, updatedAt: new Date() });
  };
  const add = () => desk.setWidgetPickerOpen(true);

  return (
    <DashboardChartLookProvider>
      <DashboardHead
        name={current?.name ?? "My dashboard"}
        editing={desk.isEditMode}
        canUndo={desk.canUndo}
        canRedo={desk.canRedo}
        onUndo={desk.undo}
        onRedo={desk.redo}
        onEdit={() => desk.setIsEditMode(true)}
        onDone={() => {
          desk.setIsEditMode(false);
          save();
        }}
        onAdd={add}
      />
      <div className="sh-kept sh-dash">
        <div className="sh-dash-bar">
          <DashboardSwitcher
            dashboards={desk.dashboards}
            currentDashboardId={desk.currentDashboardId ?? ""}
            onSelect={desk.handleSelectDashboard}
            onCreate={desk.handleCreateDashboard}
            onRename={desk.handleRenameDashboard}
            onDuplicate={desk.handleDuplicateDashboard}
            onDelete={desk.handleDeleteDashboard}
            onSetDefault={desk.handleSetDefaultDashboard}
            onExport={desk.handleExportDashboard}
            onImport={desk.handleImportDashboard}
          />
          <SaveStatusIndicator
            status={desk.saveStatus}
            lastSavedAt={desk.lastSavedAt}
            error={desk.saveError}
            isOnline={desk.isOnline}
            onRetry={save}
          />
        </div>
        <DashboardVariablesBar
          className="sh-dash-vars"
          variables={variables}
          onChange={desk.handleVariablesChange}
          showPublishAction
          showLookAndCacheControls
          exportableDashboard={
            current
              ? { name: current.name, description: current.description, variables, widgets }
              : null
          }
        />
        <h2 className="sr-only">Widgets</h2>
        {widgets.length === 0 ? (
          <DashboardEmpty onAdd={add} />
        ) : (
          <DashboardGrid
            widgets={widgets}
            variables={variables}
            isEditMode={desk.isEditMode}
            // The grid also reports its own settling: it closes gaps on load, and a phone's narrow
            // columns set it off again. Only a layout being edited is a change to save.
            onLayoutChange={desk.isEditMode ? desk.handleLayoutChange : ignoreLayout}
            onRemoveWidget={desk.handleRemoveWidget}
            onEditWidget={desk.handleEditWidget}
            onUpdateWidgetSettings={desk.handleUpdateWidgetSettings}
          />
        )}
        {desk.configDialogOpen && (
          <WidgetConfigDialog
            widget={desk.editingWidget}
            open
            onOpenChange={desk.handleCloseConfigDialog}
            onSave={desk.handleSaveWidgetConfig}
          />
        )}
        {desk.widgetPickerOpen && (
          <WidgetPicker
            open
            onOpenChange={desk.setWidgetPickerOpen}
            onAddWidget={desk.handleAddWidget}
          />
        )}
      </div>
    </DashboardChartLookProvider>
  );
}
