/**
 * Storybook full mock for ../subscription.
 *
 * The real module imports the auth server (next-auth, next/server), which crashes Vite's
 * browser build. Registered WITHOUT `{ spy: true }` in `.storybook/preview.tsx`. The account
 * menu in the uplift header reads it, and only for a signed-in visitor.
 */
import { fn } from "storybook/test";
import type { SubscriptionInfo } from "../subscription";

export const getSubscriptionStatus = fn<() => Promise<SubscriptionInfo>>();
