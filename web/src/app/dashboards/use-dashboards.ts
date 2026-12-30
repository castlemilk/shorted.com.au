"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useSession } from "next-auth/react";
import { v4 as uuidv4 } from "uuid";
import { useAutoSave } from "~/@/hooks/use-auto-save";
import { useBreakpoint } from "~/@/hooks/use-breakpoint";
import { useToast } from "~/@/hooks/use-toast";
import { isTyping, useUndoRedo } from "~/@/hooks/use-undo-redo";
import { dashboardService } from "~/@/lib/dashboard-service";
import { freePlace } from "~/@/lib/dashboard-placement";
import { getDashboardTemplate } from "~/@/lib/dashboard-templates";
import { normalizeDashboardVariables } from "~/@/lib/dashboard-variables";
import { widgetRegistry } from "~/@/lib/widget-registry";
import { getTypedSettings } from "~/@/lib/widget-settings";
import {
  type DashboardConfig,
  type DashboardVariables,
  type WidgetConfig,
  WidgetType,
} from "~/@/types/dashboard";

// Bento-style layout with varied widget sizes for visual interest
const defaultWidgets: WidgetConfig[] = [
  {
    id: "1",
    type: WidgetType.TOP_SHORTS,
    title: "Top Shorted Stocks",
    dataSource: {
      endpoint: "/api/shorts/top",
      refreshInterval: 300,
    },
    layout: { x: 0, y: 0, w: 5, h: 14, minW: 4, minH: 6 },
    settings: { period: "3m", limit: 10 },
  },
  {
    id: "2",
    type: WidgetType.INDUSTRY_TREEMAP,
    title: "Industry Short Positions",
    dataSource: {
      endpoint: "/api/shorts/industry-treemap",
      refreshInterval: 300,
    },
    layout: { x: 5, y: 0, w: 7, h: 14, minW: 4, minH: 6 },
    settings: {
      period: "3m",
      viewMode: "CURRENT_CHANGE",
      showSectorGrouping: true,
    },
  },
];

const createDefaultDashboard = (): DashboardConfig => ({
  id: `dashboard-${uuidv4()}`,
  name: "My Dashboard",
  description: "Custom dashboard configuration",
  widgets: defaultWidgets,
  isDefault: true,
  createdAt: new Date(),
  updatedAt: new Date(),
});

/**
 * A visitor's dashboards: loading, switching, editing, undo, autosave, sharing, import and
 * export, and the keyboard shortcuts. Both drawings of `/dashboards` read it.
 */
export function useDashboards() {
  const { data: session, status } = useSession();
  const { toast } = useToast();
  useBreakpoint(); // Available for responsive behavior

  // Dashboard list state
  const [dashboards, setDashboards] = useState<DashboardConfig[]>([]);
  const [currentDashboardId, setCurrentDashboardId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  // Track if initial load is complete (prevents flash of default content)
  const [isInitialized, setIsInitialized] = useState(false);

  // Edit mode state
  const [isEditMode, setIsEditMode] = useState(false);
  const [editingWidget, setEditingWidget] = useState<WidgetConfig | null>(null);
  const [configDialogOpen, setConfigDialogOpen] = useState(false);
  const [widgetPickerOpen, setWidgetPickerOpen] = useState(false);
  const [variables, setVariables] = useState<DashboardVariables>({
    ticker: "",
    sector: "",
    period: "",
  });

  // Track last saved state to prevent save loops
  const lastSavedWidgetsRef = useRef<string>("");
  // The dashboard that the page starts for someone who has none, until it is first saved
  const starterIdRef = useRef<string | null>(null);
  const beforeEditRef = useRef<WidgetConfig[]>([]);
  // Ref to access dashboards without adding to effect dependencies
  const dashboardsRef = useRef<DashboardConfig[]>([]);

  // Keep dashboardsRef in sync with dashboards state
  dashboardsRef.current = dashboards;

  // Get current dashboard
  const currentDashboard = dashboards.find((d) => d.id === currentDashboardId);

  // Undo/redo for widget changes
  // Initialize with empty array - actual widgets loaded in useEffect
  const {
    state: widgets,
    setState: setWidgets,
    undo,
    redo,
    canUndo,
    canRedo,
    reset: resetWidgets,
  } = useUndoRedo({
    initialState: [] as WidgetConfig[],
    maxHistory: 50,
    debounceMs: 500,
  });

  // A save can wait behind a rename, a change of default or a delete: it takes the name and the
  // default as they are now, and does not bring back a dashboard that is gone.
  const handleSave = useCallback(async (dashboard: DashboardConfig) => {
    const now = dashboardsRef.current.find(({ id }) => id === dashboard.id);
    if (!now) return;
    await dashboardService.saveDashboard({ ...dashboard, name: now.name, isDefault: now.isDefault });
    if (starterIdRef.current === dashboard.id) starterIdRef.current = null;
  }, []);

  const handleSaveError = useCallback((error: Error) => {
    toast({
      title: "Save failed",
      description: error.message,
      variant: "destructive",
    });
  }, [toast]);

  // Auto-save functionality
  const {
    status: saveStatus,
    lastSavedAt,
    error: saveError,
    markPending,
    saveNow,
    flush,
    isOnline,
  } = useAutoSave({
    debounceMs: 5000,
    onSave: handleSave,
    onSaveError: handleSaveError,
  });

  /** The change goes into the list as well as to the server: a switch away and back reads the list. */
  const change = useCallback(
    (updated: DashboardConfig) => {
      setDashboards((prev) => prev.map((d) => (d.id === updated.id ? updated : d)));
      markPending(updated);
    },
    [markPending],
  );

  /** Puts a dashboard on the page, with its own widgets and no history. */
  const open = useCallback(
    (dashboard: DashboardConfig) => {
      setCurrentDashboardId(dashboard.id);
      beforeEditRef.current = dashboard.widgets;
      resetWidgets(dashboard.widgets);
      setVariables(normalizeDashboardVariables(dashboard.variables));
      lastSavedWidgetsRef.current = JSON.stringify(dashboard.widgets);
    },
    [resetWidgets],
  );

  /** A dashboard of the page's own making, for someone who has none. */
  const startOne = useCallback(() => {
    const starter = createDefaultDashboard();
    starterIdRef.current = starter.id;
    setDashboards([starter]);
    open(starter);
  }, [open]);

  /** Brings the server's copy up to date, before it is renamed, copied or exported. */
  const settle = useCallback(
    async (dashboardId: string) => {
      const starter = dashboardsRef.current.find(({ id }) => id === starterIdRef.current);
      await (starter?.id === dashboardId ? saveNow(starter) : flush());
    },
    [saveNow, flush],
  );

  /** The page's own dashboard is on the server only once it is saved: beside a second one it has to be. */
  const keepStarter = useCallback(async () => {
    if (starterIdRef.current) await settle(starterIdRef.current);
  }, [settle]);

  // Auto-save when widgets change (with deduplication to prevent loops)
  useEffect(() => {
    if (!currentDashboardId || !session?.user?.id) return;

    // Serialize current widgets for comparison
    const currentWidgetsJson = JSON.stringify(widgets);

    // Skip if widgets haven't changed from last save
    if (currentWidgetsJson === lastSavedWidgetsRef.current) {
      return;
    }

    // Find the current dashboard from dashboards ref (avoids dependency on dashboards state)
    const dashboard = dashboardsRef.current.find((d) => d.id === currentDashboardId);
    if (!dashboard) return;

    // Update the ref and trigger save
    lastSavedWidgetsRef.current = currentWidgetsJson;
    change({ ...dashboard, widgets, updatedAt: new Date() });
  }, [widgets, currentDashboardId, session?.user?.id, change]);

  // Load dashboards on mount, and again when a read that failed is tried again
  useEffect(() => {
    const copyOf = (
      source: Pick<DashboardConfig, "name" | "description" | "widgets" | "variables">,
      isDefault: boolean,
    ): DashboardConfig => ({
      id: `dashboard-${uuidv4()}`,
      name: source.name,
      description: source.description,
      widgets: source.widgets.map((w, idx) => ({
        ...w,
        id: `widget-${uuidv4().slice(0, 8)}-${idx}`,
      })),
      variables: source.variables,
      isDefault,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    /** The dashboard that the address asks to copy: a shared one, or a template. */
    const asked = async () => {
      const params = new URLSearchParams(window.location.search);
      const share = params.get("share");
      if (share) {
        const { decodeShareableDashboard } = await import("~/@/lib/dashboard-portability");
        const shared = await decodeShareableDashboard(share);
        if (!shared) throw new Error("This link does not hold a dashboard");
        return { source: shared, said: `Cloned shared dashboard "${shared.name}"` };
      }
      const template = getDashboardTemplate(params.get("template"));
      return template
        ? {
            source: { ...template, variables: template.defaultVariables },
            said: `Cloned "${template.name}" template`,
          }
        : null;
    };

    const loadDashboards = async () => {
      if (!session?.user?.id) return;

      setLoading(true);
      setLoadFailed(false);
      let found: DashboardConfig[];
      try {
        found = await dashboardService.getUserDashboards();
      } catch (error) {
        // Not a new dashboard in place of theirs: the first change would save it beside them.
        console.error("Error loading dashboards:", error);
        setLoadFailed(true);
        setLoading(false);
        return;
      }

      try {
        const copy = await asked();
        if (copy) {
          const cloned = copyOf(copy.source, found.length === 0);
          await dashboardService.saveDashboard(cloned);
          setDashboards([...found, cloned]);
          open(cloned);
          window.history.replaceState({}, "", "/dashboards");
          toast({ title: copy.said });
          return;
        }
      } catch (error) {
        toast({
          title: "The dashboard was not copied",
          description: error instanceof Error ? error.message : "Unknown error",
          variant: "destructive",
        });
      } finally {
        setLoading(false);
        // Use requestAnimationFrame to ensure state updates are flushed before showing content
        requestAnimationFrame(() => {
          setIsInitialized(true);
        });
      }

      const first = found.find((d) => d.isDefault) ?? found[0];
      if (!first) return startOne();
      setDashboards(found);
      open(first);
    };

    void loadDashboards();
  }, [session?.user?.id, attempt, open, startOne, toast]);

  // The place for a new widget may be below the window: bring it into view once it is drawn.
  const addedWidgetIdRef = useRef<string | null>(null);
  useEffect(() => {
    const id = addedWidgetIdRef.current;
    const drawn = id && document.querySelector(`[data-widget-id="${id}"]`);
    if (!drawn) return;
    addedWidgetIdRef.current = null;
    drawn.scrollIntoView({ block: "nearest" });
  }, [widgets]);

  // The widgets as they were when editing began, for a Cancel to go back to. Adding a widget
  // starts editing by itself, in the same pass as the widget comes in.
  if (!isEditMode) beforeEditRef.current = widgets;
  const cancelEdit = useCallback(() => {
    setWidgets(beforeEditRef.current);
    setIsEditMode(false);
  }, [setWidgets]);

  // Widget handlers
  const handleAddWidget = useCallback((type: WidgetType) => {
    const definition = widgetRegistry.getDefinition(type);
    if (!definition) return;

    const defaultSettings = getTypedSettings(type, {});

    const size = {
      ...definition.defaultLayout,
      w: definition.defaultLayout.w ?? 4,
      h: definition.defaultLayout.h ?? 4,
    };
    const newWidget: Omit<WidgetConfig, "layout"> = {
      id: uuidv4(),
      type,
      title: type
        .replace(/_/g, " ")
        .toLowerCase()
        .replace(/\b\w/g, (l) => l.toUpperCase()),
      dataSource: {
        endpoint: "/api/widgets/" + type.toLowerCase(),
      },
      settings: defaultSettings as unknown as Record<string, unknown>,
    };

    addedWidgetIdRef.current = newWidget.id;
    setWidgets((prev) => {
      const place = freePlace(prev.map(({ layout }) => layout), size);
      return [...prev, { ...newWidget, layout: { ...size, ...place } }];
    });
    setIsEditMode(true); // Auto-enter edit mode when adding widget
  }, [setWidgets]);

  const handleRemoveWidget = useCallback((widgetId: string) => {
    setWidgets((prev) => prev.filter((w) => w.id !== widgetId));
  }, [setWidgets]);

  const handleEditWidget = useCallback(
    (widgetId: string) => {
      const widget = widgets.find((w) => w.id === widgetId);
      if (widget) {
        setEditingWidget(widget);
        setConfigDialogOpen(true);
      }
    },
    [widgets]
  );

  const handleSaveWidgetConfig = useCallback((updatedWidget: WidgetConfig) => {
    setWidgets((prev) =>
      prev.map((w) => (w.id === updatedWidget.id ? updatedWidget : w))
    );
    setEditingWidget(null);
    setConfigDialogOpen(false);
  }, [setWidgets]);

  const handleCloseConfigDialog = useCallback((open: boolean) => {
    setConfigDialogOpen(open);
    if (!open) {
      setEditingWidget(null);
    }
  }, []);

  const handleLayoutChange = useCallback((updatedWidgets: WidgetConfig[]) => {
    setWidgets(updatedWidgets);
  }, [setWidgets]);

  const handleUpdateWidgetSettings = useCallback(
    (widgetId: string, settings: Record<string, unknown>) => {
      setWidgets((prev) =>
        prev.map((w) => (w.id === widgetId ? { ...w, settings } : w))
      );
    },
    [setWidgets]
  );

  // Dashboard management handlers
  const handleSelectDashboard = useCallback((dashboardId: string) => {
    const dashboard = dashboardsRef.current.find((d) => d.id === dashboardId);
    if (dashboard) open(dashboard);
  }, [open]);

  const handleCreateDashboard = useCallback(async (name: string) => {
    const newDashboard: DashboardConfig = {
      id: `dashboard-${uuidv4()}`,
      name,
      description: "",
      widgets: [],
      isDefault: false,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    try {
      await keepStarter();
      await dashboardService.saveDashboard(newDashboard);
      setDashboards((prev) => [...prev, newDashboard]);
      open(newDashboard);
      toast({ title: "Dashboard created" });
    } catch (error) {
      toast({
        title: "Failed to create dashboard",
        description: error instanceof Error ? error.message : "Unknown error",
        variant: "destructive",
      });
    }
  }, [keepStarter, toast, open]);

  const handleRenameDashboard = useCallback(async (dashboardId: string, newName: string) => {
    try {
      await settle(dashboardId);
      await dashboardService.renameDashboard(dashboardId, newName);
      setDashboards((prev) =>
        prev.map((d) => (d.id === dashboardId ? { ...d, name: newName } : d))
      );
      toast({ title: "Dashboard renamed" });
    } catch (error) {
      toast({
        title: "Failed to rename dashboard",
        description: error instanceof Error ? error.message : "Unknown error",
        variant: "destructive",
      });
    }
  }, [settle, toast]);

  const handleDuplicateDashboard = useCallback(async (dashboardId: string, newName: string) => {
    try {
      await settle(dashboardId);
      const newId = await dashboardService.duplicateDashboard(dashboardId, newName);
      const sourceDashboard = dashboardsRef.current.find((d) => d.id === dashboardId);
      if (sourceDashboard) {
        const newDashboard: DashboardConfig = {
          ...sourceDashboard,
          id: newId,
          name: newName,
          isDefault: false,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        setDashboards((prev) => [...prev, newDashboard]);
        open(newDashboard);
        toast({ title: "Dashboard duplicated" });
      }
    } catch (error) {
      toast({
        title: "Failed to duplicate dashboard",
        description: error instanceof Error ? error.message : "Unknown error",
        variant: "destructive",
      });
    }
  }, [settle, open, toast]);

  const handleDeleteDashboard = useCallback(async (dashboardId: string) => {
    try {
      // A save on its way would bring it back.
      await flush();
      if (starterIdRef.current !== dashboardId) await dashboardService.deleteDashboard(dashboardId);
      setDashboards((prev) => prev.filter((d) => d.id !== dashboardId));

      // Switch to another dashboard if we deleted the current one
      if (currentDashboardId === dashboardId) {
        const remaining = dashboardsRef.current.filter((d) => d.id !== dashboardId);
        const next = remaining.find((d) => d.isDefault) ?? remaining[0];
        if (next) open(next);
        else startOne();
      }
      toast({ title: "Dashboard deleted" });
    } catch (error) {
      toast({
        title: "Failed to delete dashboard",
        description: error instanceof Error ? error.message : "Unknown error",
        variant: "destructive",
      });
    }
  }, [currentDashboardId, flush, toast, open, startOne]);

  const handleSetDefaultDashboard = useCallback(async (dashboardId: string) => {
    try {
      await settle(dashboardId);
      await dashboardService.setDefaultDashboard(dashboardId);
      setDashboards((prev) =>
        prev.map((d) => ({
          ...d,
          isDefault: d.id === dashboardId,
        }))
      );
      toast({ title: "Default dashboard updated" });
    } catch (error) {
      toast({
        title: "Failed to set default dashboard",
        description: error instanceof Error ? error.message : "Unknown error",
        variant: "destructive",
      });
    }
  }, [settle, toast]);

  const handleExportDashboard = useCallback(async (dashboardId: string) => {
    try {
      await settle(dashboardId);
      const json = await dashboardService.exportDashboard(dashboardId);
      const blob = new Blob([json], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `dashboard-${dashboardId}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      toast({ title: "Dashboard exported" });
    } catch (error) {
      toast({
        title: "Failed to export dashboard",
        description: error instanceof Error ? error.message : "Unknown error",
        variant: "destructive",
      });
    }
  }, [settle, toast]);

  const handleImportDashboard = useCallback(async (raw: string) => {
    try {
      const { parsePortableDashboard, serializeDashboardJson } = await import(
        "~/@/lib/dashboard-portability"
      );
      const parsed = await parsePortableDashboard(raw);
      const normalizedJson = serializeDashboardJson(parsed);
      await keepStarter();
      const newId = await dashboardService.importDashboard(normalizedJson);
      const newDashboard: DashboardConfig = {
        id: newId,
        name: parsed.name,
        description: parsed.description,
        widgets: parsed.widgets,
        variables: parsed.variables,
        isDefault: false,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      if (parsed.variables) {
        await dashboardService.saveDashboard(newDashboard);
      }
      setDashboards((prev) => [...prev, newDashboard]);
      open(newDashboard);
      toast({ title: "Dashboard imported" });
    } catch (error) {
      toast({
        title: "Failed to import dashboard",
        description: error instanceof Error ? error.message : "Unknown error",
        variant: "destructive",
      });
    }
  }, [keepStarter, toast, open]);

  const handleVariablesChange = useCallback(
    (next: DashboardVariables) => {
      setVariables(next);
      const dashboard = dashboardsRef.current.find(
        (d) => d.id === currentDashboardId,
      );
      if (!dashboard) return;
      change({ ...dashboard, variables: next, widgets, updatedAt: new Date() });
    },
    [currentDashboardId, widgets, change],
  );

  // Keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (isTyping(e)) return;

      // 'e' to toggle edit mode
      if (e.key === "e" && !e.metaKey && !e.ctrlKey) {
        setIsEditMode((prev) => !prev);
      }

      // 'a' to add widget (in edit mode)
      if (e.key === "a" && !e.metaKey && !e.ctrlKey && isEditMode) {
        setWidgetPickerOpen(true);
      }

      // Cmd/Ctrl + S to save
      if ((e.metaKey || e.ctrlKey) && e.key === "s") {
        e.preventDefault();
        if (currentDashboard) {
          void saveNow({
            ...currentDashboard,
            widgets,
            updatedAt: new Date(),
          });
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isEditMode, currentDashboard, widgets, saveNow]);

  // False until the visitor's dashboards are loaded and on screen.
  const ready = !(status === "loading" || !session || loading || !isInitialized);

  return {
    dashboards,
    currentDashboardId,
    currentDashboard,
    ready,
    /** The read failed. Nothing is shown in its place, and `tryAgain` reads once more. */
    loadFailed,
    tryAgain: () => setAttempt((n) => n + 1),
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
  };
}
