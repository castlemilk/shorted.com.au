/**
 * Storybook full mock for ../alerts, which imports the auth server. The uplift's alerts page reads
 * and changes a member's alerts through it. A story gives the answers.
 */
import { fn } from "storybook/test";
import type * as actions from "../alerts";

const offline = () => Promise.resolve({ ok: false as const, error: "No answer in Storybook." });

export const createAlertMonitor = fn<typeof actions.createAlertMonitor>(offline);
export const listAlertMonitors = fn<typeof actions.listAlertMonitors>(offline);
export const listAlertEvents = fn<typeof actions.listAlertEvents>(offline);
export const setAlertMonitorStatus = fn<typeof actions.setAlertMonitorStatus>(offline);
export const setAlertMonitorLevel = fn<typeof actions.setAlertMonitorLevel>(offline);
export const deleteAlertMonitor = fn<typeof actions.deleteAlertMonitor>(offline);
