"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { type DashboardTemplate } from "~/@/lib/dashboard-templates";
import { type PublishedCommunityDashboard } from "~/@/lib/community-dashboards";
import { type DashboardVariables, type WidgetConfig } from "~/@/types/dashboard";
import {
  decodeShareableDashboard,
  encodeShareableDashboard,
  type ImportedDashboardPayload,
} from "~/@/lib/dashboard-portability";
import { normalizeDashboardVariables } from "~/@/lib/dashboard-variables";
import { useCopied } from "~/@/hooks/use-copied";

/** Counts a clone of a published desk. A failure is not the visitor's concern. */
export function countClone(deskId: string) {
  void fetch(
    `/api/community-dashboards/${encodeURIComponent(deskId)}/interact`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "clone" }),
    },
  ).catch(() => undefined);
}

/**
 * The templates page's state: the chosen template or the desk a link shares, its variables,
 * the category filter and the community's desks.
 */
export function useTemplates(templates: readonly DashboardTemplate[]) {
  const [selectedId, setSelectedId] = useState<string>(
    templates[0]?.id ?? "asx-market-overview",
  );
  const selected = useMemo(
    () => templates.find((t) => t.id === selectedId) ?? templates[0]!,
    [templates, selectedId],
  );
  const [variables, setVariables] = useState<DashboardVariables>(
    () => selected.defaultVariables ?? { ticker: "", sector: "", period: "3m" },
  );
  const [sharedDashboard, setSharedDashboard] =
    useState<ImportedDashboardPayload | null>(null);
  const [sharedToken, setSharedToken] = useState<string | null>(null);
  // The preview's tiles as they were changed, and the desk they belong to.
  const [tried, setTried] = useState<{ on: WidgetConfig[]; widgets: WidgetConfig[] } | null>(null);
  const [categoryFilter, setCategoryFilter] = useState<string>("All");
  const share = useCopied();
  const [communityDesks, setCommunityDesks] = useState<
    PublishedCommunityDashboard[]
  >([]);
  const [upvotedIds, setUpvotedIds] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (typeof fetch !== "function") return;
    let active = true;
    void fetch("/api/community-dashboards")
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { dashboards?: PublishedCommunityDashboard[] } | null) => {
        if (active && Array.isArray(data?.dashboards)) {
          setCommunityDesks(data.dashboards);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  const handleUpvoteCommunityDesk = async (deskId: string) => {
    if (upvotedIds[deskId]) return;
    setUpvotedIds((prev) => ({ ...prev, [deskId]: true }));
    setCommunityDesks((prev) =>
      prev.map((d) => (d.id === deskId ? { ...d, upvotes: d.upvotes + 1 } : d)),
    );
    try {
      await fetch(`/api/community-dashboards/${encodeURIComponent(deskId)}/interact`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "upvote" }),
      });
    } catch {
      // Optimistic count stays local if network fails
    }
  };

  const handlePreviewCommunityDesk = (desk: PublishedCommunityDashboard) => {
    setSharedDashboard({
      name: desk.name,
      description: desk.description,
      variables: desk.variables,
      widgets: desk.widgets,
    });
    setSharedToken(desk.shareToken);
    setVariables(
      normalizeDashboardVariables(
        desk.variables ?? { ticker: "", sector: "", period: "3m" },
      ),
    );
  };

  const categories = useMemo(
    () => ["All", ...Array.from(new Set(templates.map((t) => t.category)))],
    [templates],
  );
  const filteredTemplates = useMemo(
    () =>
      categoryFilter === "All"
        ? templates
        : templates.filter((t) => t.category === categoryFilter),
    [templates, categoryFilter],
  );

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const shareParam = params.get("share");
    const templateParam = params.get("template");
    const tickerParam = params.get("ticker");
    const periodParam = params.get("period");

    if (shareParam) {
      let active = true;
      void decodeShareableDashboard(shareParam).then((decoded) => {
        if (!active || !decoded) return;
        setSharedDashboard(decoded);
        setSharedToken(shareParam);
        setVariables(
          normalizeDashboardVariables(
            decoded.variables ?? { ticker: "", sector: "", period: "3m" },
          ),
        );
      });
      return () => {
        active = false;
      };
    }

    if (templateParam) {
      const match = templates.find((t) => t.id === templateParam);
      if (match) {
        setSelectedId(match.id);
        setVariables(
          normalizeDashboardVariables({
            ...match.defaultVariables,
            ...(tickerParam ? { ticker: tickerParam } : {}),
            ...(periodParam ? { period: periodParam } : {}),
          }),
        );
      }
    }
  }, [templates]);

  const handleSelectTemplate = (tpl: DashboardTemplate) => {
    setSharedDashboard(null);
    setSharedToken(null);
    setTried(null);
    setSelectedId(tpl.id);
    setVariables(tpl.defaultVariables ?? { ticker: "", sector: "", period: "" });
    if (typeof window !== "undefined" && Boolean(window.location.search)) {
      window.history.replaceState({}, "", "/templates");
    }
  };

  const activeName = sharedDashboard?.name ?? selected.name;
  const activeDescription =
    sharedDashboard?.description && sharedDashboard.description.length > 0
      ? sharedDashboard.description
      : selected.description;
  // What is chosen in a tile of the preview holds until another desk is picked.
  const deskWidgets = sharedDashboard?.widgets ?? selected.widgets;
  const activeWidgets = tried?.on === deskWidgets ? tried.widgets : deskWidgets;
  const handleTryWidgetSettings = useCallback(
    (widgetId: string, settings: Record<string, unknown>) =>
      setTried((now) => ({
        on: deskWidgets,
        widgets: (now?.on === deskWidgets ? now.widgets : deskWidgets).map((widget) =>
          widget.id === widgetId
            ? { ...widget, settings: { ...widget.settings, ...settings } }
            : widget,
        ),
      })),
    [deskWidgets],
  );
  const cloneHref = sharedToken
    ? `/dashboards?share=${encodeURIComponent(sharedToken)}`
    : `/dashboards?template=${encodeURIComponent(selected.id)}`;

  const handleCopyDeskShareLink = async () => {
    if (typeof window === "undefined") return;
    const token = encodeShareableDashboard({
      name: activeName,
      description: activeDescription,
      variables,
      widgets: activeWidgets,
    });
    if (!token) return;
    const url = `${window.location.origin}/templates?share=${encodeURIComponent(token)}`;
    if (!(await share.copy(url))) {
      window.history.replaceState({}, "", `/templates?share=${encodeURIComponent(token)}`);
    }
  };

  return {
    selected,
    variables,
    setVariables,
    sharedDashboard,
    categoryFilter,
    setCategoryFilter,
    copiedShareLink: share.copied !== null,
    shareLabel: share.copied ? "Link copied" : share.failed ? "Copy the address bar" : "Share desk",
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
  };
}
