import { type PublicCommunityThread } from "~/@/types/community";

export interface CommunityPromptSeed {
  id: string;
  label: string;
  type: PublicCommunityThread["type"];
  title: string;
  body: string;
}

export interface PromptSeedContext {
  stockCode: string;
  companyName?: string;
  percentageShorted: number;
  change30d?: number | null;
  change7d?: number | null;
  peakPct?: number | null;
  daysToCover?: number | null;
}

/**
 * Generates deterministic, data-anchored community discussion starters from a
 * stock's live ASIC metrics so visitors react to concrete evidence rather than
 * a blank thread composer.
 */
export function buildCommunityPromptSeeds(
  ctx: PromptSeedContext,
): CommunityPromptSeed[] {
  const code = ctx.stockCode.trim().toUpperCase();
  const labelName = ctx.companyName ? `${ctx.companyName} (${code})` : code;
  const pct = Number.isFinite(ctx.percentageShorted) ? ctx.percentageShorted : 0;
  const prompts: CommunityPromptSeed[] = [];

  if (typeof ctx.change30d === "number" && ctx.change30d >= 1.5) {
    prompts.push({
      id: "shorts-building",
      label: `Shorts up +${ctx.change30d.toFixed(2)} pp (30d)`,
      type: "bear",
      title: `${code} short interest rose +${ctx.change30d.toFixed(2)} pp over 30 days — what is the bear thesis?`,
      body: `ASIC short interest in ${labelName} is now ${pct.toFixed(2)}% (+${ctx.change30d.toFixed(2)} pp over the past 30 days).\n\nWhat specific filing, earnings risk, or macro catalyst explains the new short positioning?`,
    });
  } else if (typeof ctx.change30d === "number" && ctx.change30d <= -1.5) {
    prompts.push({
      id: "shorts-covering",
      label: `Shorts down ${ctx.change30d.toFixed(2)} pp (30d)`,
      type: "catalyst",
      title: `${code} short covering (${ctx.change30d.toFixed(2)} pp in 30d) — squeeze or thesis complete?`,
      body: `Short interest in ${labelName} has fallen ${Math.abs(ctx.change30d).toFixed(2)} pp over the past 30 days to ${pct.toFixed(2)}%.\n\nAre bears taking profits, or is a positive catalyst forcing an unwind?`,
    });
  }

  if (pct >= 8) {
    prompts.push({
      id: "crowded-register",
      label: `Elevated ${pct.toFixed(1)}% short interest`,
      type: "question",
      title: `${code} at ${pct.toFixed(2)}% shorted — bull vs bear evidence check`,
      body: `${labelName} currently sits at ${pct.toFixed(2)}% reported short interest${
        ctx.daysToCover && ctx.daysToCover > 0
          ? ` (~${ctx.daysToCover.toFixed(1)} days to cover)`
          : ""
      }.\n\nKey bull case evidence:\n- \n\nKey bear case evidence:\n- `,
    });
  }

  if (
    typeof ctx.peakPct === "number" &&
    ctx.peakPct > 0 &&
    pct >= ctx.peakPct * 0.9 &&
    pct >= 3
  ) {
    prompts.push({
      id: "near-peak",
      label: `Near peak (${ctx.peakPct.toFixed(1)}%)`,
      type: "catalyst",
      title: `${code} short interest is near its historical peak (${ctx.peakPct.toFixed(2)}%)`,
      body: `Current short interest (${pct.toFixed(2)}%) is within 10% of ${code}'s recorded peak (${ctx.peakPct.toFixed(2)}%). What upcoming ASX announcement or results date could break the standoff?`,
    });
  }

  // Always offer at least one clean baseline evidence prompt
  if (prompts.length < 2) {
    prompts.push({
      id: "evidence-question",
      label: "Ask an evidence question",
      type: "question",
      title: `Key upcoming catalyst or risk for ${code}?`,
      body: `Tracking ${labelName}${pct > 0 ? ` (${pct.toFixed(2)}% shorted in latest ASIC T+4 report)` : ""}. Which upcoming ASX filing, operational update, or balance-sheet metric matters most from here?`,
    });
  }

  return prompts.slice(0, 3);
}
