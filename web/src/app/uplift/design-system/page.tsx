import {
  BRAND_TOKENS,
  CHART_TOKENS,
  DONT_RULES,
  DO_RULES,
  MEANING_TOKENS,
  RADIUS_SCALE,
  RAMP_TOKENS,
  SURFACE_TOKENS,
  TYPE_SCALE,
  type Token,
} from "@/lib/uplift/design-tokens";
import { cn } from "~/@/lib/utils";
import { eyebrow } from "~/@/lib/uplift/typography";

import { Section } from "./showcase";

// A pure render over the token registry, so it prerenders once.
export const dynamic = "force-static";

const PARTS = [
  ["colour", "Colour"],
  ["type", "Type"],
  ["shape", "Shape"],
  ["rules", "Rules"],
] as const;

export default function DesignSystemFoundationsPage() {
  return (
    <>
      <nav aria-label="On this page" className="mt-8 flex flex-wrap gap-x-5 gap-y-2 text-sm">
        {PARTS.map(([id, label]) => (
          <a key={id} href={`#${id}`} className="text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
            {label}
          </a>
        ))}
      </nav>

      <Section
        id="colour"
        title="Colour"
        intro={
          <>
            Tokens are declared in <Code>src/styles/globals.css</Code> and named once more in{" "}
            <Code>tailwind.config.ts</Code>, so <Code>bg-card</Code>, <Code>text-gain</Code> and{" "}
            <Code>hsl(var(--chart-2))</Code> all read the same value. Dark is the default theme.
          </>
        }
      >
        <TokenGroup label="Surfaces, ink and lines" tokens={SURFACE_TOKENS} />
        <TokenGroup label="Coral, the one accent" tokens={BRAND_TOKENS} />
        <TokenGroup label="Direction and notices" tokens={MEANING_TOKENS} />
        <TokenGroup label="Chart series and furniture" tokens={CHART_TOKENS} />
        <TokenGroup label="Level and change ramps" tokens={RAMP_TOKENS} />
      </Section>

      <Section
        id="type"
        title="Type"
        intro="Space Grotesk for headings, Inter for reading, IBM Plex Mono for every figure, ticker and kicker."
      >
        <dl className="grid gap-5">
          {TYPE_SCALE.map((step) => (
            <div key={step.role} className="grid gap-1 border-b border-border-subtle pb-5 last:border-0 md:grid-cols-[12rem_1fr] md:gap-6">
              <dt>
                <span className={eyebrow}>{step.role}</span>
                <span className="mt-1 block text-xs text-muted-foreground">{step.spec}</span>
              </dt>
              <dd className={cn("min-w-0 break-words", step.cls)}>{step.sample}</dd>
            </div>
          ))}
        </dl>
      </Section>

      <Section id="shape" title="Shape" intro="A corner softens as the surface grows. A card is flat at rest: a hairline and a step in surface do the separating.">
        <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
          {RADIUS_SCALE.map((step) => (
            <li key={step.tw} className="grid gap-2">
              <span aria-hidden className={cn("block h-16 border border-border-strong bg-card", step.tw)} />
              <span className="font-mono text-xs">{step.tw}</span>
              <span className="text-xs text-muted-foreground">
                {step.px === 999 ? "pill" : `${step.px}px`}: {step.use}
              </span>
            </li>
          ))}
        </ul>
      </Section>

      <Section id="rules" title="Rules">
        <div className="grid gap-8 md:grid-cols-2">
          <RuleList label="Do" rules={DO_RULES} />
          <RuleList label="Do not" rules={DONT_RULES} />
        </div>
      </Section>
    </>
  );
}

const Code = ({ children }: { children: React.ReactNode }) => (
  <code className="rounded-sm bg-muted px-1 py-0.5 font-mono text-[0.85em]">{children}</code>
);

/** A token group, each token as its light and dark value side by side. */
function TokenGroup({ label, tokens }: { label: string; tokens: Token[] }) {
  return (
    <div className="grid gap-3">
      <h3 className={eyebrow}>{label}</h3>
      <ul className="grid gap-x-6 gap-y-3 sm:grid-cols-2 xl:grid-cols-3">
        {tokens.map((token) => (
          <li key={token.name} className="flex items-start gap-3">
            <span aria-hidden className="mt-0.5 flex shrink-0 overflow-hidden rounded-md border border-border-strong">
              <span className="block h-9 w-7" style={{ background: `hsl(${token.light})` }} />
              <span className="block h-9 w-7" style={{ background: `hsl(${token.dark})` }} />
            </span>
            <span className="min-w-0">
              <span className="block font-mono text-xs">--{token.name}</span>
              <span className="block text-xs text-muted-foreground text-pretty">{token.role}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function RuleList({ label, rules }: { label: string; rules: readonly string[] }) {
  return (
    <div>
      <h3 className={eyebrow}>{label}</h3>
      <ul className="mt-3 grid gap-2 text-sm">
        {rules.map((rule) => (
          <li key={rule} className="border-b border-border-subtle pb-2 text-pretty last:border-0">
            {rule}
          </li>
        ))}
      </ul>
    </div>
  );
}
