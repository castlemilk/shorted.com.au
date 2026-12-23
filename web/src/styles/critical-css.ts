/**
 * Critical CSS - Inline styles for above-the-fold content
 * 
 * This is exported as a TypeScript string to be inlined in the HTML <head>
 * to prevent render-blocking and FOUC (Flash of Unstyled Content)
 */

export const criticalCSS = `
/* Critical CSS - CSS variables and body styles only.
 * DO NOT duplicate Tailwind utility classes here (.flex, .hidden, .w-full, etc.)
 * because this inline <style> renders AFTER the external Tailwind <link> stylesheet,
 * which means these rules would override Tailwind's responsive variants
 * (e.g., .flex here overrides @media(min-width:768px){.md\\:hidden{display:none}}). */

/* CSS Variables - Amber Terminal Glow Theme */
:root {
  --background: 40 25% 97%;
  --foreground: 19 18% 24%;
  --muted: 40 15% 94%;
  /* IBM Plex Mono is the app face. The stack reads next/font's --font-plex-mono, set
     on <html> (layout.tsx), not the family name (Next 14 hashed that name). The literal
     name is var()'s fallback: a var() with no fallback to an undefined property
     invalidates the declaration, and Storybook and the unit tests have no next/font class. */
  --font-sans: var(--font-plex-mono, "IBM Plex Mono"), "JetBrains Mono", "Fira Code", ui-monospace, monospace;
}

.dark {
  --background: 0 0% 5%;
  --foreground: 48 52% 81%;
  --muted: 0 0% 12%;
}

/* The UI uplift (config/ui-variant.mjs): the same variables under the attribute
   the head script sets before the first paint. The values are globals.css's
   uplift blocks (font-contract.test.ts holds the stacks together). The extra
   attribute outranks the classic blocks above, which render after the
   stylesheet. */
:root[data-ui="uplift"] {
  --background: 40 23% 95%;
  --foreground: 240 7% 6%;
  --muted: 40 19.1% 90.8%;
  --font-sans: var(--font-inter, "Inter"), ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
  --font-display: var(--font-space-grotesk, "Space Grotesk"), var(--font-inter, "Inter"), ui-sans-serif, system-ui, sans-serif;
  --font-mono: var(--font-plex-mono, "IBM Plex Mono"), ui-monospace, "SF Mono", Menlo, Consolas, monospace;
}

:root[data-ui="uplift"].dark {
  --background: 240 7% 6%;
  --foreground: 40 23% 95%;
  --muted: 240 5.4% 14.5%;
}

body {
  margin: 0;
  padding: 0;
  font-family: var(--font-sans), system-ui, -apple-system, sans-serif;
  background-color: hsl(var(--background));
  color: hsl(var(--foreground));
  -webkit-font-smoothing: antialiased;
  -moz-osx-font-smoothing: grayscale;
}

/* Loading skeleton - Critical for perceived performance */
@keyframes pulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.5; }
}

/* CLS guard for the client-gated login banner (the stock Overview only):
   layout.tsx's pre-paint script adds html.anon when no session cookie is
   present; reserving the banner's rendered height here means the
   post-hydration insert fills space instead of pushing content down.
   The banner is one line at every width (login-prompt-banner.tsx), so one
   height serves every breakpoint: the 44px banner plus the 2px border of the
   wrapper the page draws round it. Change one and change the other.
   Dismissing the banner removes .anon (user-input shifts are CLS-exempt). */
.login-slot { min-height: 0; }
html.anon .login-slot { min-height: 46px; margin-bottom: 1rem; }
`.trim();

