/** Storybook full mock for ../email-verification, which imports the auth server. */
import { fn } from "storybook/test";

export const sendAlertVerificationEmail = fn(() => Promise.resolve({ ok: true as const, status: "sent" as const }));
