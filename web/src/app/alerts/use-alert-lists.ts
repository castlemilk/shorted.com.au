"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSession } from "next-auth/react";
import {
  deleteAlertMonitor,
  listAlertEvents,
  listAlertMonitors,
  setAlertMonitorStatus,
} from "~/app/actions/alerts";
import { ALERT_EVENTS_QUERY_KEY, ALERT_MONITORS_QUERY_KEY } from "./alert-model";

/** The signed-in user's monitors and fired alerts, for the current page and the uplift's. */

const ACTION_FAILED = "Could not update the monitor. Try again shortly.";
const DELETE_FAILED = "Could not delete the monitor. Try again shortly.";

const EVENTS_LIMIT = 20;

export function useAlertMonitors() {
  const { data: session, status } = useSession();
  const signedIn = status === "authenticated" && !!session?.user;
  const verified = session?.user?.emailVerified === true;
  const queryClient = useQueryClient();
  const [actionError, setActionError] = useState<string | null>(null);

  const query = useQuery({
    queryKey: ALERT_MONITORS_QUERY_KEY,
    queryFn: () => listAlertMonitors(),
    enabled: signedIn,
  });

  function refreshAfterChange() {
    void queryClient.invalidateQueries({ queryKey: ALERT_MONITORS_QUERY_KEY });
    void queryClient.invalidateQueries({ queryKey: ALERT_EVENTS_QUERY_KEY });
  }

  const statusMutation = useMutation({
    mutationFn: ({ id, next }: { id: string; next: "active" | "paused" }) =>
      setAlertMonitorStatus(id, next),
    onSuccess: (result) => {
      setActionError(result.ok ? null : result.error);
    },
    onError: () => setActionError(ACTION_FAILED),
    onSettled: refreshAfterChange,
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => deleteAlertMonitor(id),
    onSuccess: (result) => {
      setActionError(result.ok ? null : result.error);
    },
    onError: () => setActionError(DELETE_FAILED),
    onSettled: refreshAfterChange,
  });

  const busyId = statusMutation.isPending
    ? statusMutation.variables?.id
    : deleteMutation.isPending
      ? deleteMutation.variables
      : undefined;

  return { status, signedIn, verified, query, actionError, busyId, statusMutation, deleteMutation };
}

export function useAlertEvents() {
  const { data: session, status } = useSession();
  const signedIn = status === "authenticated" && !!session?.user;

  const query = useQuery({
    queryKey: [...ALERT_EVENTS_QUERY_KEY, EVENTS_LIMIT],
    queryFn: () => listAlertEvents({ limit: EVENTS_LIMIT }),
    enabled: signedIn,
  });

  return { status, signedIn, query };
}
