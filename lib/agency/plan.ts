// Media plan: a client's month of budget, split by channel, with targets. Pure code (unit-tested).
import type { Row } from "../skills/types.ts";
import { num, str } from "../skills/util.ts";

export type PlanChannel = { channel: string; budget: number };
export type MediaPlan = { month: string; total: number; channels: PlanChannel[]; targetRoas: number | null; targetCpa: number | null; targetMer: number | null };

export const MAX_CHANNELS = 12;
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Plain-words problems with a plan; empty = fine to save. */
export function checkPlan(p: MediaPlan): string[] {
  const out: string[] = [];
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(p.month)) out.push("Pick a month.");
  if (!(p.total > 0)) out.push("The month's total budget must be more than $0.");
  if (!p.channels.length) out.push("Add at least one channel.");
  if (p.channels.length > MAX_CHANNELS) out.push(`A plan can have at most ${MAX_CHANNELS} channels.`);
  if (p.channels.some((c) => !c.channel.trim())) out.push("Every channel needs a name.");
  if (p.channels.some((c) => !(c.budget >= 0) || !Number.isFinite(c.budget))) out.push("Channel budgets can't be negative.");
  const names = p.channels.map((c) => c.channel.trim().toLowerCase());
  if (new Set(names).size !== names.length) out.push("Each channel can appear once.");
  const sum = p.channels.reduce((a, c) => a + (c.budget || 0), 0);
  if (p.total > 0 && Math.abs(sum - p.total) > 1) out.push(`The channels add up to $${Math.round(sum).toLocaleString("en-US")}, but the total is $${Math.round(p.total).toLocaleString("en-US")}.`);
  for (const [k, label] of [["targetRoas", "ROAS"], ["targetCpa", "CPA"], ["targetMer", "MER"]] as const) {
    const v = p[k];
    if (v !== null && !(v > 0)) out.push(`The ${label} target must be more than 0, or left empty.`);
  }
  return out;
}

/** Split a total across channels in proportion to weights, in whole dollars that add up exactly. */
export function splitByWeights(total: number, weights: { channel: string; weight: number }[]): PlanChannel[] {
  const w = weights.filter((x) => x.weight > 0);
  const all = w.reduce((a, x) => a + x.weight, 0);
  if (!(total > 0) || !all) return [];
  const out = w.map((x) => ({ channel: x.channel, budget: Math.floor((total * x.weight) / all) }));
  const left = Math.round(total) - out.reduce((a, c) => a + c.budget, 0);
  const biggest = out.reduce((b, c) => (c.budget > b.budget ? c : b), out[0]);
  biggest.budget += left;
  return out;
}

/** Each channel's spend in the last `days` days of data (the "keep doing what we do" split). */
export function recentSpend(daily: Row[], days = 30): { channel: string; weight: number }[] {
  const dates = [...new Set(daily.map((r) => str(r, "date")))].sort();
  const cut = dates[Math.max(0, dates.length - days)] ?? "";
  const by = new Map<string, number>();
  for (const r of daily) if (str(r, "date") >= cut) by.set(str(r, "channel"), (by.get(str(r, "channel")) ?? 0) + num(r, "spend"));
  return [...by].map(([channel, weight]) => ({ channel, weight })).sort((a, b) => b.weight - a.weight);
}

export type PaceRow = { channel: string; budget: number; mtd: number; rate: number; projected: number; pace: number | null; needed: number; status: "on" | "over" | "under" | "no_data" };

/**
 * Spend against the plan. Uses the last day of data inside the plan's month as "today", the last 7 days as the
 * running rate, and the same thresholds as the pacing check: above 105% = over, below 90% = under.
 */
export function planPacing(plan: MediaPlan, daily: Row[]) {
  const [y, m] = plan.month.split("-").map(Number);
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const inMonth = daily.filter((r) => str(r, "date").startsWith(plan.month));
  const last = inMonth.map((r) => str(r, "date")).sort().at(-1) ?? "";
  const elapsed = last ? Number(last.slice(8, 10)) : 0;
  const remaining = daysInMonth - elapsed;
  const rows: PaceRow[] = plan.channels.map((c) => {
    const rs = inMonth.filter((r) => same(str(r, "channel"), c.channel));
    if (!rs.length) return { channel: c.channel, budget: c.budget, mtd: 0, rate: 0, projected: 0, pace: null, needed: remaining > 0 ? c.budget / remaining : 0, status: "no_data" };
    const mtd = rs.reduce((a, r) => a + num(r, "spend"), 0);
    const byDay = new Map<string, number>();
    for (const r of rs) byDay.set(str(r, "date"), (byDay.get(str(r, "date")) ?? 0) + num(r, "spend"));
    const recent = [...byDay].sort((a, b) => a[0].localeCompare(b[0])).slice(-7).map((x) => x[1]);
    const rate = recent.reduce((a, x) => a + x, 0) / recent.length;
    const projected = mtd + rate * remaining;
    const pace = c.budget > 0 ? projected / c.budget : null;
    const needed = remaining > 0 ? Math.max(0, c.budget - mtd) / remaining : 0;
    return { channel: c.channel, budget: c.budget, mtd, rate, projected, pace, needed, status: pace === null ? "no_data" : pace > 1.05 ? "over" : pace < 0.9 ? "under" : "on" };
  });
  const planned = new Set(plan.channels.map((c) => c.channel.trim().toLowerCase()));
  const unplanned = [...new Set(inMonth.filter((r) => num(r, "spend") > 0 && !planned.has(str(r, "channel").trim().toLowerCase())).map((r) => str(r, "channel")))];
  const mtd = rows.reduce((a, r) => a + r.mtd, 0), projected = rows.reduce((a, r) => a + r.projected, 0);
  return { rows, elapsed, remaining, daysInMonth, lastDate: last, mtd, projected, pace: plan.total > 0 && last ? projected / plan.total : null, unplanned };
}

export const monthOf = (day: string) => day.slice(0, 7);

const PLATFORM_WORDS: Record<string, string[]> = { google: ["google", "youtube", "pmax", "performance max"], meta: ["meta", "facebook", "instagram"], tiktok: ["tiktok"] };
/**
 * Dollars left in this month's plan for a platform (planned minus where the month is heading), plus the days left.
 * Null when the plan has no channel for that platform or there's no spend data: then the plan can't be checked.
 */
export function planRoom(platform: string, pace: ReturnType<typeof planPacing> | null): { room: number; daysLeft: number } | null {
  if (!pace || !pace.lastDate) return null;
  const words = PLATFORM_WORDS[platform] ?? [];
  const rows = pace.rows.filter((r) => r.status !== "no_data" && words.some((w) => r.channel.toLowerCase().includes(w)));
  if (!rows.length) return null;
  return { room: rows.reduce((a, r) => a + (r.budget - r.projected), 0), daysLeft: pace.remaining };
}
