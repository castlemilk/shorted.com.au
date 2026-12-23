/**
 * Storybook full mock for ../auth.
 *
 * The real module imports the auth server (next-auth, next/server), which crashes Vite's
 * browser build. Registered WITHOUT `{ spy: true }` in `.storybook/preview.tsx`. The sign-in
 * and sign-out buttons in the uplift header import it.
 */
import { fn } from "storybook/test";

export const signInAction = fn<() => Promise<void>>();
