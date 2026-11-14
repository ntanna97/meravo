import type { Account } from "@/lib/agency/load";
import { describe, platformName } from "@/lib/agency/changes";
import { buildReport } from "@/lib/agency/report";

/** This week's report from an account: numbers, plan pace, the changes applied in the report's week, and what's next. */
export function buildClientReport(acct: Account) {
  const daily = acct.data.channel_daily ?? [];
  const to = daily.map((r) => String(r.date ?? "")).sort().at(-1) ?? "";
  const from = to ? new Date(new Date(`${to}T00:00:00Z`).getTime() - 6 * 86_400_000).toISOString().slice(0, 10) : "";
  const changes = acct.sets.filter((s) => s.appliedOn && s.appliedOn >= from && s.appliedOn <= to).flatMap((s) => s.items.map((it) => `${platformName(s.platform)}: ${describe(it)}`));
  const next = [
    ...acct.sets.filter((s) => s.state === "to_approve" || s.state === "to_apply").map((s) => `${s.state === "to_approve" ? "Proposed" : "Approved, going live"}: ${s.title} (${s.items.length} change${s.items.length === 1 ? "" : "s"} on ${platformName(s.platform)})`),
    ...acct.headlines.map((h) => `${h.title}${h.impact ? ` (${h.impact})` : ""}`),
  ];
  return buildReport({ channelDaily: daily, storeDaily: acct.data.store_daily ?? [], pace: acct.plan && acct.pace ? { ...acct.pace, month: acct.month, total: acct.plan.total } : null, changes, next });
}
