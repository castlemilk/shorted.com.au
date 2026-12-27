"use client";

import dynamic from "next/dynamic";
import { DashboardLayout } from "~/@/components/layouts/dashboard-layout";
// react-grid-layout + react-resizable (~764KB) live inside DashboardGrid and are
// useless until the user's dashboards load from the network. Code-split the grid
// into its own chunk so it never blocks first paint / hydration of the page shell.
const DashboardGrid = dynamic(
  () => import("~/@/components/dashboard/dashboard-grid").then((m) => m.DashboardGrid),
  {
    ssr: false,
    loading: () => (
      <div className="grid grid-cols-12 gap-4">
        <div className="col-span-12 lg:col-span-5">
          <Skeleton className="h-[400px] w-full rounded-lg" />
        </div>
        <div className="col-span-12 lg:col-span-7">
          <Skeleton className="h-[400px] w-full rounded-lg" />
        </div>
      </div>
    ),
  },
);
import { WidgetConfigDialog } from "~/@/components/dashboard/widget-config-dialog";
import { WidgetPicker } from "~/@/components/dashboard/widget-picker";
import { DashboardSwitcher } from "~/@/components/dashboard/dashboard-switcher";
import { SaveStatusIndicator } from "~/@/components/dashboard/save-status-indicator";
import { Button } from "~/@/components/ui/button";
import { Plus, Pen, Save, Undo2, Redo2 } from "lucide-react";
import { DashboardVariablesBar } from "~/@/components/dashboard/dashboard-variables-bar";
import { DashboardChartLookProvider } from "~/@/components/dashboard/dashboard-chart-look-context";
import { LoaderCircle } from "lucide-react";
import { Skeleton } from "~/@/components/ui/skeleton";
import { useDashboards } from "./use-dashboards";

export default function Dashboards() {
  const {
    dashboards,
    currentDashboardId,
    currentDashboard,
    ready,
    loadFailed,
    tryAgain,
    isEditMode,
    setIsEditMode,
    cancelEdit,
    editingWidget,
    configDialogOpen,
    widgetPickerOpen,
    setWidgetPickerOpen,
    variables,
    widgets,
    undo,
    redo,
    canUndo,
    canRedo,
    saveStatus,
    lastSavedAt,
    saveError,
    saveNow,
    isOnline,
    handleAddWidget,
    handleRemoveWidget,
    handleEditWidget,
    handleSaveWidgetConfig,
    handleCloseConfigDialog,
    handleLayoutChange,
    handleUpdateWidgetSettings,
    handleSelectDashboard,
    handleCreateDashboard,
    handleRenameDashboard,
    handleDuplicateDashboard,
    handleDeleteDashboard,
    handleSetDefaultDashboard,
    handleExportDashboard,
    handleImportDashboard,
    handleVariablesChange,
  } = useDashboards();

  if (loadFailed) {
    return (
      <DashboardLayout fullWidth>
        <div role="alert" className="flex flex-col items-center gap-3 py-24 text-center">
          <h1 className="text-lg font-semibold">Your dashboards did not load</h1>
          <p className="text-sm text-muted-foreground">
            Nothing has changed in them. Try again in a moment.
          </p>
          <Button variant="outline" onClick={tryAgain}>
            Try again
          </Button>
        </div>
      </DashboardLayout>
    );
  }

  // Loading state - show skeleton until dashboards are fully loaded and initialized
  if (!ready) {
    return (
      <DashboardLayout fullWidth>
        <div className="flex flex-col gap-4">
          {/* Header skeleton */}
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-3">
              <Skeleton className="h-9 w-44" />
              <Skeleton className="h-5 w-24" />
            </div>
            <div className="flex items-center gap-2">
              <Skeleton className="h-9 w-20" />
              <Skeleton className="h-9 w-28" />
            </div>
          </div>

          {/* Dashboard grid skeleton - mimics bento layout */}
          <div className="grid grid-cols-12 gap-4">
            {/* Left widget skeleton (5 cols) */}
            <div className="col-span-12 lg:col-span-5">
              <Skeleton className="h-[400px] w-full rounded-lg" />
            </div>
            {/* Right widget skeleton (7 cols) */}
            <div className="col-span-12 lg:col-span-7">
              <Skeleton className="h-[400px] w-full rounded-lg" />
            </div>
          </div>

          {/* Loading indicator */}
          <div className="flex items-center justify-center gap-2 text-muted-foreground">
            <LoaderCircle className="h-4 w-4 animate-spin" />
            <span className="text-sm">Loading dashboard...</span>
          </div>
        </div>
      </DashboardLayout>
    );
  }

  return (
    <DashboardLayout fullWidth>
      <DashboardChartLookProvider>
        <div className="flex flex-col gap-4">
          {/* Header */}
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-3">
              <DashboardSwitcher
                dashboards={dashboards}
                currentDashboardId={currentDashboardId ?? ""}
                onSelect={handleSelectDashboard}
                onCreate={handleCreateDashboard}
                onRename={handleRenameDashboard}
                onDuplicate={handleDuplicateDashboard}
                onDelete={handleDeleteDashboard}
                onSetDefault={handleSetDefaultDashboard}
                onExport={handleExportDashboard}
                onImport={handleImportDashboard}
              />
              <SaveStatusIndicator
                status={saveStatus}
                lastSavedAt={lastSavedAt}
                error={saveError}
                isOnline={isOnline}
                onRetry={() => {
                  if (currentDashboard) {
                    void saveNow({
                      ...currentDashboard,
                      widgets,
                      updatedAt: new Date(),
                    });
                  }
                }}
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {/* Undo/Redo buttons (only in edit mode) */}
              {isEditMode && (
                <>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={undo}
                    disabled={!canUndo}
                    title="Undo (Cmd+Z)"
                    aria-label="Undo"
                  >
                    <Undo2 className="h-4 w-4" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={redo}
                    disabled={!canRedo}
                    title="Redo (Cmd+Shift+Z)"
                    aria-label="Redo"
                  >
                    <Redo2 className="h-4 w-4" />
                  </Button>
                </>
              )}

              {/* Edit/Save button */}
              {isEditMode && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={cancelEdit}
                >
                  Cancel
                </Button>
              )}
              <Button
                variant={isEditMode ? "default" : "outline"}
                size="sm"
                onClick={() => {
                  if (isEditMode) {
                    setIsEditMode(false);
                    // Force save on exit
                    if (currentDashboard) {
                      void saveNow({
                        ...currentDashboard,
                        widgets,
                        updatedAt: new Date(),
                      });
                    }
                  } else {
                    setIsEditMode(true);
                  }
                }}
              >
                {isEditMode ? (
                  <>
                    <Save className="mr-2 h-4 w-4" />
                    Save Layout
                  </>
                ) : (
                  <>
                    <Pen className="mr-2 h-4 w-4" />
                    Edit
                  </>
                )}
              </Button>

              {/* Add Widget button */}
              {isEditMode && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setWidgetPickerOpen(true)}
                >
                  <Plus className="mr-2 h-4 w-4" />
                  Add Widget
                </Button>
              )}
            </div>
          </div>

          {/* Paprika-style Global Dashboard Variables + YAML Export */}
          <DashboardVariablesBar
            variables={variables}
            onChange={handleVariablesChange}
            showPublishAction
            showLookAndCacheControls
            exportableDashboard={
              currentDashboard
                ? {
                    name: currentDashboard.name,
                    description: currentDashboard.description,
                    variables,
                    widgets,
                  }
                : null
            }
          />

          {/* Dashboard Grid */}
          <DashboardGrid
            widgets={widgets}
            variables={variables}
            isEditMode={isEditMode}
            onLayoutChange={handleLayoutChange}
            onRemoveWidget={handleRemoveWidget}
            onEditWidget={handleEditWidget}
            onUpdateWidgetSettings={handleUpdateWidgetSettings}
          />

          {/* Widget Config Dialog */}
          <WidgetConfigDialog
            widget={editingWidget}
            open={configDialogOpen}
            onOpenChange={handleCloseConfigDialog}
            onSave={handleSaveWidgetConfig}
          />

          {/* Widget Picker */}
          <WidgetPicker
            open={widgetPickerOpen}
            onOpenChange={setWidgetPickerOpen}
            onAddWidget={handleAddWidget}
          />
        </div>
      </DashboardChartLookProvider>
    </DashboardLayout>
  );
}
