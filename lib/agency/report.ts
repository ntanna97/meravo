// The weekly client report: a frozen snapshot in plain words, built from the client's own numbers. Pure (unit-tested).
import type { Row } from "../skills/types.ts";
import { num, str } from "../skills/util.ts";
import type { planPacing } from "./plan.ts";

export type ReportBody = {
  version: 1;
  week: { from: string; to: string };
  headline: string;
  figures: { label: string; value: string; hint?: string }[];
  channels: { channel: string; spend: number; revenue: number; roas: number | null; change: number | null }[];
  plan: { month: string; total: number; projected: number; pace: number } | null;
  changes: string[];
  next: string[];
};

const usd = (v: number) => `$${Math.round(v).toLocaleString("en-US")}`;
const pct = (v: number) => `${v >= 0 ? "+" : "−"}${Math.abs(Math.round(v * 100))}%`;
const addDays = (day: string, n: number) => { const d = new Date(`${day}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

export function buildReport(o: { channelDaily: Row[]; storeDaily: Row[]; pace: (ReturnType<typeof planPacing> & { month: string; total: number }) | null; changes: string[]; next: string[] }): ReportBody | null {
  const to = o.channelDaily.map((r) => str(r, "date")).sort().at(-1);
  if (!to) return null;
  const from = addDays(to, -6), prevFrom = addDays(to, -13), prevTo = addDays(to, -7);
  const within = (rows: Row[], a: string, b: string) => rows.filter((r) => str(r, "date") >= a && str(r, "date") <= b);
  const sum = (rows: Row[], k: string) => rows.reduce((s, r) => s + num(r, k), 0);
  const now = within(o.channelDaily, from, to), before = within(o.channelDaily, prevFrom, prevTo);
  const spend = sum(now, "spend"), revenue = sum(now, "revenue"), spendBefore = sum(before, "spend");
  const store = sum(within(o.storeDaily, from, to), "revenue");
  const names = [...new Set(now.map((r) => str(r, "channel")))];
  const channels = names.map((channel) => {
    const a = now.filter((r) => str(r, "channel") === channel), b = before.filter((r) => str(r, "channel") === channel);
    const s = sum(a, "spend"), sb = sum(b, "spend");
    return { channel, spend: s, revenue: sum(a, "revenue"), roas: s > 0 ? sum(a, "revenue") / s : null, change: sb > 0 ? s / sb - 1 : null };
  }).filter((c) => c.spend > 0).sort((a, b) => b.spend - a.spend);
  const figures = [
    { label: "Ad spend", value: usd(spend), hint: spendBefore > 0 ? `${pct(spend / spendBefore - 1)} on the week before` : undefined },
    { label: "Sales the ad platforms claim", value: usd(revenue), hint: spend > 0 ? `${(revenue / spend).toFixed(2)}× return` : undefined },
    ...(store > 0 && spend > 0 ? [{ label: "All store sales per ad dollar", value: `${(store / spend).toFixed(2)}×`, hint: `${usd(store)} total sales` }] : []),
  ];
  const plan = o.pace && o.pace.pace !== null ? { month: o.pace.month, total: o.pace.total, projected: o.pace.projected, pace: o.pace.pace } : null;
  const paceLine = plan ? (plan.pace > 1.05 ? `On course to spend ${usd(plan.projected)}, above the ${usd(plan.total)} plan.` : plan.pace < 0.9 ? `On course to spend ${usd(plan.projected)}, below the ${usd(plan.total)} plan.` : `On course for ${usd(plan.projected)} against a ${usd(plan.total)} plan.`) : "";
  const headline = `${usd(spend)} spent across ${channels.length} channel${channels.length === 1 ? "" : "s"} in the week to ${to}.${paceLine ? ` ${paceLine}` : ""}`;
  return { version: 1, week: { from, to }, headline, figures, channels, plan, changes: o.changes.slice(0, 40), next: o.next.slice(0, 5) };
}
