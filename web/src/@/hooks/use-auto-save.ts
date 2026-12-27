"use client";

import { useState, useCallback, useRef, useEffect } from "react";
import { type SaveStatus, type DashboardConfig } from "@/types/dashboard";

interface UseAutoSaveOptions {
  /** Debounce delay in milliseconds (default: 1500ms) */
  debounceMs?: number;
  /** Function to save the dashboard */
  onSave: (dashboard: DashboardConfig) => Promise<void>;
  /** Callback when save fails */
  onSaveError?: (error: Error) => void;
}

interface UseAutoSaveReturn {
  /** Current save status */
  status: SaveStatus;
  /** Last successful save timestamp */
  lastSavedAt: Date | null;
  /** Error message if save failed */
  error: string | null;
  /** Save this one, and whatever else waits, now */
  saveNow: (dashboard: DashboardConfig) => Promise<void>;
  /** Save whatever waits now */
  flush: () => Promise<void>;
  /** Save this one after the debounce delay */
  markPending: (dashboard: DashboardConfig) => void;
  /** Is currently online? */
  isOnline: boolean;
}

/**
 * Saves dashboards a moment after they change. The latest of each dashboard waits in `waiting`
 * until it is saved: through a switch to another dashboard, a save that is still running, a lost
 * connection, a failed save, and a walk to another page.
 */
export function useAutoSave({
  debounceMs = 1500,
  onSave,
  onSaveError,
}: UseAutoSaveOptions): UseAutoSaveReturn {
  const [status, setStatus] = useState<SaveStatus>("idle");
  const [lastSavedAt, setLastSavedAt] = useState<Date | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== "undefined" ? navigator.onLine : true
  );

  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const waiting = useRef(new Map<string, DashboardConfig>());
  const running = useRef<Promise<void> | null>(null);

  const stopTimer = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };

  /** One save after another until none waits. A failure ends it and keeps what was not saved. */
  const saveAll = useCallback(async () => {
    // What comes in while this runs comes round too.
    for (const [id, dashboard] of waiting.current) {
      if (!navigator.onLine) {
        setStatus("offline");
        return;
      }
      waiting.current.delete(id);
      setStatus("saving");
      setError(null);
      try {
        await onSave(dashboard);
      } catch (err) {
        // A newer version may have come in while this one was on its way.
        if (!waiting.current.has(id)) waiting.current.set(id, dashboard);
        const failure = err instanceof Error ? err : new Error("Save failed");
        setStatus("error");
        setError(failure.message);
        onSaveError?.(failure);
        return;
      }
      setLastSavedAt(new Date());
    }
    setStatus("saved");
    // Reset to idle after showing "saved" briefly
    setTimeout(() => {
      setStatus((current) => (current === "saved" ? "idle" : current));
    }, 2000);
  }, [onSave, onSaveError]);

  const flush = useCallback(async () => {
    stopTimer();
    // One that is running takes what waits when it gets there.
    if (!running.current && waiting.current.size > 0) {
      running.current = saveAll().finally(() => {
        running.current = null;
      });
    }
    await running.current;
  }, [saveAll]);

  const markPending = useCallback(
    (dashboard: DashboardConfig) => {
      waiting.current.set(dashboard.id, dashboard);
      setStatus(navigator.onLine ? "pending" : "offline");
      stopTimer();
      timer.current = setTimeout(() => void flush(), debounceMs);
    },
    [debounceMs, flush]
  );

  const saveNow = useCallback(
    (dashboard: DashboardConfig) => {
      waiting.current.set(dashboard.id, dashboard);
      return flush();
    },
    [flush]
  );

  // Track online/offline status
  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      setStatus((current) => (current === "offline" ? "idle" : current));
      void flush();
    };
    const handleOffline = () => {
      setIsOnline(false);
      setStatus("offline");
    };
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, [flush]);

  // A closed tab cannot save, so the browser asks first.
  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (waiting.current.size === 0 && !running.current) return;
      e.preventDefault();
      e.returnValue = "You have unsaved changes. Are you sure you want to leave?";
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, []);

  // A walk to another page of the site can.
  const flushRef = useRef(flush);
  useEffect(() => {
    flushRef.current = flush;
  }, [flush]);
  useEffect(() => () => void flushRef.current(), []);

  return { status, lastSavedAt, error, saveNow, flush, markPending, isOnline };
}
