// Ready-made change sets from the checks Meravo already runs (pure).
import type { Data } from "../skills/registry.ts";
import { wastedSpend } from "../skills/run/google.ts";
import { pacing } from "../skills/run/ops.ts";
import { proposeFromPacing, type ChangeItem, type Platform } from "./changes.ts";

/** Search terms that spent with no sales, as exact negative keywords on their own campaign. */
export function proposeNegatives(d: Data, limit = 50): ChangeItem[] {
  const rows = wastedSpend(d).downloads?.find((x) => x.filename === "exclude-search-terms.csv")?.rows ?? [];
  const seen = new Set<string>();
  return rows.flatMap((r) => {
    const campaign = String(r.Campaign ?? ""), keyword = String(r.Keyword ?? "").replace(/^\[|\]$/g, "");
    const k = `${campaign}|${keyword}`.toLowerCase();
    if (!campaign || !keyword || seen.has(k)) return [];
    seen.add(k);
    return [{ kind: "negative" as const, campaign, keyword, match: "exact" as const }];
  }).slice(0, limit);
}

export const proposeBudgets = (d: Data, platform: Platform, maxDailyPct: number): ChangeItem[] => proposeFromPacing(pacing(d), platform, d, maxDailyPct);
