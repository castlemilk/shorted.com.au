"use server";

import { Code, ConnectError, createClient } from "@connectrpc/connect";

import {
  conditionUsesThreshold,
  type AlertEventView,
  type AlertMonitorView,
} from "~/app/alerts/alert-model";
import {
  AlertMonitorCadence,
  AlertMonitorCondition,
  AlertMonitorScope,
  AlertMonitorStatus,
} from "~/gen/shorts/v1alpha1/alerts_pb";
import { AlertsService } from "~/gen/shorts/v1alpha1/alerts_pb";
import { isFlagOn } from "~/@/lib/flags/read";
import { visitorFrom } from "~/@/lib/flags/visitor";
import { UPLIFT_FLAG_KEY } from "~/@/lib/uplift/keys";
import { auth } from "~/server/auth";
import { createSignedInTransport } from "./auth-transport";
import {
  alertErrorMessage,
  eventToView,
  monitorToView,
  timestampToIso,
} from "./alert-mapping";

const SIGN_IN_TO_MANAGE = "Sign in to manage your alerts.";
const LIST_FAILED = "Could not load your alerts. Try again shortly.";
const UPDATE_FAILED = "Could not update the monitor. Try again shortly.";
const DELETE_FAILED = "Could not delete the monitor. Try again shortly.";
const CREATE_LIMIT_REACHED =
  "You already have the most active alerts allowed. Pause or delete one to add another.";

export type AlertMonitorScopeInput = "industry" | "stock";
export type AlertMonitorConditionInput =
  | "short-interest-above"
  | "short-interest-rises"
  | "new-top-ten-entry"
  | "director-trade"
  | "substantial-holder"
  | "capital-raising"
  | "gross-short-spike"
  | "cash-runway-below";
export type AlertMonitorCadenceInput = "Daily" | "Weekly";

export type CreateAlertMonitorInput = {
  scope: AlertMonitorScopeInput;
  target: string;
  condition: AlertMonitorConditionInput;
  threshold?: string;
  cadence: AlertMonitorCadenceInput;
};

/** Why an alert was not saved, where the page can offer a way on. */
export type CreateAlertFailure = "sign-in" | "premium" | "exists" | "limit";

export type CreateAlertMonitorResult =
  | {
      ok: true;
      /** False when the saved alert will not be emailed (no verified address). */
      emailDeliverable: boolean;
      monitor: {
        id: string;
        scope: AlertMonitorScopeInput;
        target: string;
        condition: AlertMonitorConditionInput;
        threshold: number | null;
        cadence: AlertMonitorCadenceInput;
        createdAt: string | null;
      };
    }
  | { ok: false; error: string; reason?: CreateAlertFailure };

export type ListAlertMonitorsResult =
  | {
      ok: true;
      monitors: AlertMonitorView[];
      /** YYYY-MM-DD of the latest report the evaluator checked; null before its first run. */
      checkedThroughReportDate: string | null;
    }
  | { ok: false; error: string };

export type ListAlertEventsResult =
  | { ok: true; events: AlertEventView[]; totalCount: number }
  | { ok: false; error: string };

export type UpdateAlertMonitorStatusResult =
  | { ok: true; monitor: AlertMonitorView }
  | { ok: false; error: string };

export type DeleteAlertMonitorResult =
  | { ok: true }
  | { ok: false; error: string };

export async function createAlertMonitor(
  input: CreateAlertMonitorInput,
): Promise<CreateAlertMonitorResult> {
  const session = await auth();
  if (!session?.user?.id) {
    return { ok: false, error: "Sign in to save alerts.", reason: "sign-in" };
  }

  const target = normalizeTarget(input.scope, input.target);
  if (!target) {
    return { ok: false, error: "Choose an industry or ASX code first." };
  }

  const usesThreshold = conditionUsesThreshold(input.condition);
  const thresholdValue = Number.parseFloat(input.threshold ?? "");
  if (
    usesThreshold &&
    (!Number.isFinite(thresholdValue) ||
      thresholdValue <= 0 ||
      thresholdValue > 100)
  ) {
    return { ok: false, error: "Enter a threshold between 0 and 100." };
  }

  try {
    // The address decides whether the saved alert is emailed. The transport reads it
    // once, so the result can tell the form whether to say so.
    const { transport, email: address } = await createSignedInTransport({
      withEmail: true,
    });
    const client = createClient(AlertsService, transport);
    const response = await client.createAlertMonitor({
      scope:
        input.scope === "industry"
          ? AlertMonitorScope.INDUSTRY
          : AlertMonitorScope.STOCK,
      target,
      condition: mapCondition(input.condition),
      threshold: usesThreshold ? thresholdValue : 0,
      hasThreshold: usesThreshold,
      cadence:
        input.cadence === "Weekly"
          ? AlertMonitorCadence.WEEKLY
          : AlertMonitorCadence.DAILY,
    });

    if (!response.monitor) {
      return { ok: false, error: "The monitor was not saved." };
    }

    return {
      ok: true,
      emailDeliverable: address !== "",
      monitor: {
        id: response.monitor.id,
        scope: input.scope,
        target: response.monitor.target || target,
        condition: input.condition,
        threshold: response.monitor.hasThreshold
          ? response.monitor.threshold
          : null,
        cadence: input.cadence,
        createdAt: timestampToIso(response.monitor.createdAt),
      },
    };
  } catch (error) {
    const reason = createFailure(error);
    return {
      ok: false,
      error: mapCreateMonitorError(error),
      ...(reason ? { reason } : {}),
    };
  }
}

/** The signed-in user's monitors, with the last trigger for each. */
export async function listAlertMonitors(): Promise<ListAlertMonitorsResult> {
  const session = await auth();
  if (!session?.user?.id) {
    return { ok: false, error: SIGN_IN_TO_MANAGE };
  }

  try {
    const { transport } = await createSignedInTransport({ withEmail: true });
    const client = createClient(AlertsService, transport);
    const response = await client.listAlertMonitors({ limit: 50, offset: 0 });
    return {
      ok: true,
      monitors: response.monitors.map(monitorToView),
      checkedThroughReportDate: response.checkedThroughReportDate || null,
    };
  } catch (error) {
    return { ok: false, error: alertErrorMessage(error, LIST_FAILED) };
  }
}

/** Recent alert events for the signed-in user, newest report first. */
export async function listAlertEvents(
  input: { limit?: number; monitorId?: string } = {},
): Promise<ListAlertEventsResult> {
  const session = await auth();
  if (!session?.user?.id) {
    return { ok: false, error: SIGN_IN_TO_MANAGE };
  }

  const requested =
    typeof input.limit === "number" && Number.isFinite(input.limit)
      ? Math.trunc(input.limit)
      : 20;
  const limit = Math.min(Math.max(requested, 1), 100);

  try {
    const { transport } = await createSignedInTransport({ withEmail: true });
    const client = createClient(AlertsService, transport);
    const response = await client.listAlertEvents({
      limit,
      offset: 0,
      monitorId: input.monitorId ?? "",
    });
    return {
      ok: true,
      events: response.events.map(eventToView),
      totalCount: response.totalCount,
    };
  } catch (error) {
    return {
      ok: false,
      error: alertErrorMessage(
        error,
        "Could not load recent alerts. Try again shortly.",
      ),
    };
  }
}

/**
 * Pause or resume one of the signed-in user's monitors. Pausing never needs
 * Premium; resuming does, and the server answers PermissionDenied without it.
 */
export async function setAlertMonitorStatus(
  id: string,
  status: "active" | "paused",
): Promise<UpdateAlertMonitorStatusResult> {
  const session = await auth();
  if (!session?.user?.id) {
    return { ok: false, error: SIGN_IN_TO_MANAGE };
  }

  try {
    const { transport } = await createSignedInTransport({ withEmail: true });
    const client = createClient(AlertsService, transport);
    const response = await client.updateAlertMonitorStatus({
      id: id.trim(),
      status:
        status === "paused"
          ? AlertMonitorStatus.PAUSED
          : AlertMonitorStatus.ACTIVE,
    });
    if (!response.monitor) {
      return { ok: false, error: UPDATE_FAILED };
    }
    return { ok: true, monitor: monitorToView(response.monitor) };
  } catch (error) {
    return { ok: false, error: alertErrorMessage(error, UPDATE_FAILED) };
  }
}

export type UpdateAlertMonitorLevelResult =
  | { ok: true; monitor: AlertMonitorView }
  | { ok: false; error: string; reason?: CreateAlertFailure };

/** Give one of the signed-in user's monitors another level. What it has sent stays as it was. */
export async function setAlertMonitorLevel(
  id: string,
  level: number,
): Promise<UpdateAlertMonitorLevelResult> {
  const session = await auth();
  if (!session?.user?.id) {
    return { ok: false, error: SIGN_IN_TO_MANAGE, reason: "sign-in" };
  }
  if (!Number.isFinite(level) || level <= 0 || level > 100) {
    return { ok: false, error: "Enter a threshold between 0 and 100." };
  }
  // Part of the redesign alone, so it answers only to someone who has that.
  if (!(await isFlagOn(UPLIFT_FLAG_KEY, visitorFrom(session.user)))) {
    return { ok: false, error: UPDATE_FAILED };
  }

  try {
    const { transport } = await createSignedInTransport({ withEmail: true });
    const client = createClient(AlertsService, transport);
    const response = await client.updateAlertMonitorThreshold({ id: id.trim(), threshold: level });
    if (!response.monitor) {
      return { ok: false, error: UPDATE_FAILED };
    }
    return { ok: true, monitor: monitorToView(response.monitor) };
  } catch (error) {
    const reason = createFailure(error);
    return {
      ok: false,
      error: alertErrorMessage(error, UPDATE_FAILED),
      ...(reason ? { reason } : {}),
    };
  }
}

/** Delete one of the signed-in user's monitors and its event history. */
export async function deleteAlertMonitor(
  id: string,
): Promise<DeleteAlertMonitorResult> {
  const session = await auth();
  if (!session?.user?.id) {
    return { ok: false, error: SIGN_IN_TO_MANAGE };
  }

  try {
    const { transport } = await createSignedInTransport({ withEmail: true });
    const client = createClient(AlertsService, transport);
    await client.deleteAlertMonitor({ id: id.trim() });
    return { ok: true };
  } catch (error) {
    return { ok: false, error: alertErrorMessage(error, DELETE_FAILED) };
  }
}

function normalizeTarget(
  scope: AlertMonitorScopeInput,
  target: string,
): string {
  const normalized = target.trim().replace(/\s+/g, " ");
  return scope === "stock" ? normalized.toUpperCase() : normalized;
}

function mapCondition(
  condition: AlertMonitorConditionInput,
): AlertMonitorCondition {
  switch (condition) {
    case "short-interest-above":
      return AlertMonitorCondition.SHORT_INTEREST_ABOVE;
    case "short-interest-rises":
      return AlertMonitorCondition.SHORT_INTEREST_RISES;
    case "new-top-ten-entry":
      return AlertMonitorCondition.NEW_TOP_TEN_ENTRY;
    case "director-trade":
      return AlertMonitorCondition.DIRECTOR_TRADE;
    case "substantial-holder":
      return AlertMonitorCondition.SUBSTANTIAL_HOLDER;
    case "capital-raising":
      return AlertMonitorCondition.CAPITAL_RAISING;
    case "gross-short-spike":
      return AlertMonitorCondition.GROSS_SHORT_SPIKE;
    case "cash-runway-below":
      return AlertMonitorCondition.CASH_RUNWAY_BELOW;
  }
}

function createFailure(error: unknown): CreateAlertFailure | undefined {
  if (!(error instanceof ConnectError)) return undefined;
  switch (error.code) {
    case Code.PermissionDenied:
      return "premium";
    case Code.AlreadyExists:
      return "exists";
    case Code.Unauthenticated:
      return "sign-in";
    case Code.ResourceExhausted:
      return "limit";
  }
  return undefined;
}

function mapCreateMonitorError(error: unknown): string {
  if (error instanceof ConnectError) {
    if (error.code === Code.PermissionDenied) {
      return "Upgrade to Premium to save alerts.";
    }
    if (error.code === Code.AlreadyExists) {
      return "That monitor is already active.";
    }
    if (error.code === Code.Unauthenticated) {
      return "Sign in to save alerts.";
    }
    if (error.code === Code.InvalidArgument) {
      return error.rawMessage || "Check the alert settings and try again.";
    }
    if (error.code === Code.ResourceExhausted) {
      return CREATE_LIMIT_REACHED;
    }
  }

  return "Could not save the monitor. Try again shortly.";
}
