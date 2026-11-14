// Change sets: every change to a client's ad account is proposed, checked, approved, exported and then
// compared with the account. Pure code (unit-tested). Nothing here talks to an ad platform.
import type { Data } from "../skills/registry.ts";
import type { Row } from "../skills/types.ts";
import { num, str } from "../skills/util.ts";

export type Platform = "google" | "meta" | "tiktok";
export const PLATFORMS: { id: Platform; name: string; feed: string | null }[] = [
  { id: "google", name: "Google Ads", feed: "google_campaigns" },
  { id: "meta", name: "Meta Ads", feed: "meta_ads" },
  { id: "tiktok", name: "TikTok Ads", feed: null },
];
export const platformName = (p: string) => PLATFORMS.find((x) => x.id === p)?.name ?? p;

export type ChangeItem =
  | { kind: "budget"; campaign: string; from: number; to: number }
  | { kind: "status"; campaign: string; to: "paused" | "enabled" }
  | { kind: "negative"; campaign: string; keyword: string; match: "exact" | "phrase" | "broad" };

export const MAX_ITEMS = 200;
export const DEFAULT_MAX_DAILY_PCT = 20;
const text = (v: unknown, max: number) => String(v ?? "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, max);
const money = (v: unknown) => Math.round(Number(v) * 100) / 100;

/** Turn whatever the form sent into clean items; anything malformed is reported, never guessed. */
export function cleanItems(raw: unknown): { items: ChangeItem[]; errors: string[] } {
  const errors: string[] = [], items: ChangeItem[] = [];
  if (!Array.isArray(raw) || !raw.length) return { items, errors: ["Add at least one change."] };
  if (raw.length > MAX_ITEMS) return { items, errors: [`A change set can hold at most ${MAX_ITEMS} changes. Split it in two.`] };
  raw.forEach((r, i) => {
    const o = (r ?? {}) as Record<string, unknown>, n = i + 1;
    const campaign = text(o.campaign, 200);
    if (!campaign) return void errors.push(`Change ${n}: the campaign name is missing.`);
    if (o.kind === "budget") {
      const from = money(o.from), to = money(o.to);
      if (!Number.isFinite(from) || from < 0 || !Number.isFinite(to) || to < 0) return void errors.push(`Change ${n}: budgets must be $0 or more.`);
      if (from === to) return void errors.push(`Change ${n}: the new budget is the same as the current one.`);
      items.push({ kind: "budget", campaign, from, to });
    } else if (o.kind === "status") {
      if (o.to !== "paused" && o.to !== "enabled") return void errors.push(`Change ${n}: choose pause or resume.`);
      items.push({ kind: "status", campaign, to: o.to });
    } else if (o.kind === "negative") {
      const keyword = text(o.keyword, 80).replace(/^["\[]|["\]]$/g, "");
      const match = o.match === "exact" || o.match === "broad" ? o.match : "phrase";
      if (!keyword) return void errors.push(`Change ${n}: the keyword is missing.`);
      items.push({ kind: "negative", campaign, keyword, match });
    } else errors.push(`Change ${n}: unknown kind of change.`);
  });
  const seen = new Set<string>();
  items.forEach((it, i) => {
    const k = `${it.kind}|${it.campaign.toLowerCase()}|${it.kind === "negative" ? `${it.keyword.toLowerCase()}|${it.match}` : ""}`;
    if (seen.has(k)) errors.push(`Change ${i + 1}: "${it.campaign}" already has this kind of change in the set.`);
    seen.add(k);
  });
  return { items, errors };
}

export type Problem = { index: number; text: string };

/**
 * The guardrails, checked before anyone can approve:
 * - no campaign's daily budget moves by more than `maxDailyPct` in one go (a brand-new budget counts as too big);
 * - the set must not take the month over the plan (`room` = dollars left in the plan for this platform, when known);
 * - negative keywords are a Google Ads change.
 */
export function guardItems(items: ChangeItem[], o: { platform: Platform; maxDailyPct: number; daysLeft?: number; room?: number | null }): Problem[] {
  const out: Problem[] = [];
  items.forEach((it, index) => {
    if (it.kind === "budget") {
      if (it.from === 0) out.push({ index, text: `${it.campaign}: there is no current budget to compare with, so this can't be checked against the ${o.maxDailyPct}% limit. Set the starting budget in the ad platform first.` });
      else if (Math.abs(it.to - it.from) / it.from > o.maxDailyPct / 100 + 1e-9)
        out.push({ index, text: `${it.campaign}: $${it.from} to $${it.to} a day is a ${Math.round((Math.abs(it.to - it.from) / it.from) * 100)}% move. This client's limit is ${o.maxDailyPct}% in one day.` });
    }
    if (it.kind === "negative" && o.platform !== "google") out.push({ index, text: `${it.campaign}: negative keywords only exist in Google Ads.` });
  });
  if (o.room !== null && o.room !== undefined && o.daysLeft) {
    const extra = items.reduce((a, it) => a + (it.kind === "budget" ? it.to - it.from : 0), 0) * o.daysLeft;
    if (extra > o.room + 1) out.push({ index: -1, text: `Together these raise this month's spend by about $${Math.round(extra).toLocaleString("en-US")}, but the media plan has $${Math.max(0, Math.round(o.room)).toLocaleString("en-US")} left for this platform.` });
  }
  return out;
}

/** The furthest a budget may move today towards a target without breaking the daily limit. */
export function stepTowards(from: number, target: number, maxDailyPct: number) {
  if (from <= 0) return target;
  const cap = from * (maxDailyPct / 100);
  // Round towards the current budget, so a step at the limit never lands a cent over it.
  return target > from ? Math.min(target, Math.floor((from + cap) * 100) / 100) : Math.max(target, Math.ceil((from - cap) * 100) / 100);
}

/** Latest known daily budget (or, where the report has none, the last 7 days' average spend) per campaign. */
export function currentBudgets(platform: Platform, d: Data): { campaign: string; budget: number; basis: "budget" | "spend" }[] {
  const rows = platform === "google" ? d.google_campaigns ?? [] : platform === "meta" ? d.meta_ads ?? [] : [];
  const by = new Map<string, Row[]>();
  for (const r of rows) { const k = str(r, "campaign"); if (k) by.set(k, [...(by.get(k) ?? []), r]); }
  return [...by].map(([campaign, rs]) => {
    const days = new Map<string, { cost: number; budget: number }>();
    for (const r of rs) { const x = days.get(str(r, "date")) ?? { cost: 0, budget: 0 }; x.cost += num(r, "cost"); x.budget = Math.max(x.budget, num(r, "budget")); days.set(str(r, "date"), x); }
    const sorted = [...days].sort((a, b) => a[0].localeCompare(b[0]));
    const lastBudget = sorted.at(-1)?.[1].budget ?? 0;
    const week = sorted.slice(-7).map((x) => x[1].cost);
    const rate = Math.round((week.reduce((a, x) => a + x, 0) / Math.max(1, week.length)) * 100) / 100;
    return lastBudget > 0 ? { campaign, budget: lastBudget, basis: "budget" as const } : { campaign, budget: rate, basis: "spend" as const };
  }).filter((x) => x.budget > 0).sort((a, b) => b.budget - a.budget);
}

/** Budget changes that move each off-pace campaign towards the daily amount that lands on its month budget. */
export function proposeFromPacing(pace: { platform: string; campaign: string; pace: number; needed: number }[], platform: Platform, d: Data, maxDailyPct: number): ChangeItem[] {
  const now = new Map(currentBudgets(platform, d).map((x) => [x.campaign, x.budget]));
  return pace.filter((p) => p.platform === platformName(platform) && (p.pace > 1.05 || p.pace < 0.9)).flatMap((p) => {
    const from = now.get(p.campaign);
    if (!from) return [];
    const to = stepTowards(from, Math.round(p.needed * 100) / 100, maxDailyPct);
    return to === from ? [] : [{ kind: "budget" as const, campaign: p.campaign, from, to }];
  });
}

const cell = (v: string | number) => {
  let s = String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // never let a spreadsheet run a campaign name as a formula
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const csv = (head: string[], rows: (string | number)[][]) => [head, ...rows].map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "changes";

export type ExportFile = { filename: string; csv: string; steps: string[]; note: string };

/**
 * The file to import into the platform's own bulk tool, plus the steps to apply it.
 * Column names follow each tool's import sheet as of November 2026; the bulk tool previews every change before it
 * posts, so a renamed column shows up there as "unrecognised" rather than as a wrong change.
 */
export function exportFile(platform: Platform, title: string, items: ChangeItem[]): ExportFile {
  const name = `meravo-${platform}-${slug(title)}.csv`;
  const status = (s: "paused" | "enabled") => (s === "paused" ? "Paused" : platform === "google" ? "Enabled" : "Active");
  if (platform === "google") {
    const rows = items.map((it) => it.kind === "budget" ? [it.campaign, it.to, "", "", ""] : it.kind === "status" ? [it.campaign, "", status(it.to), "", ""]
      : [it.campaign, "", "", it.keyword, `Campaign Negative ${it.match[0].toUpperCase()}${it.match.slice(1)}`]);
    return { filename: name, csv: csv(["Campaign", "Budget", "Campaign Status", "Keyword", "Criterion Type"], rows), note: "For Google Ads Editor.",
      steps: ["Open Google Ads Editor and click “Get recent changes” for this account.", "Account → Import → From file, and choose this file.", "Check the preview: every row should say “Edited” or “Added”, none “Unrecognised”.", "Click “Finish and review changes”, then “Keep”.", "Click “Post” to send the changes to Google Ads.", "Come back here and click “I applied it”."] };
  }
  if (platform === "meta") {
    const rows = items.filter((it) => it.kind !== "negative").map((it) => it.kind === "budget" ? [it.campaign, "", it.to] : [it.campaign, status((it as { to: "paused" | "enabled" }).to), ""]);
    return { filename: name, csv: csv(["Campaign Name", "Campaign Status", "Campaign Daily Budget"], rows), note: "For Meta Ads Manager's import. Budgets here are campaign budgets; if this client sets budgets on ad sets, change those by hand using this file as the list.",
      steps: ["Open Meta Ads Manager for this ad account.", "Click “Export & import” → “Import ads in bulk”, and choose this file.", "Read the preview and check the number of edited campaigns matches this change set.", "Click “Import”, then “Review and publish”.", "Come back here and click “I applied it”."] };
  }
  const rows = items.filter((it) => it.kind !== "negative").map((it) => it.kind === "budget" ? [it.campaign, "", it.to] : [it.campaign, it.to === "paused" ? "Paused" : "Active", ""]);
  return { filename: name, csv: csv(["Campaign Name", "Campaign Status", "Campaign Budget"], rows), note: "For TikTok Ads Manager's bulk import. TikTok's sheet needs its own ID columns, so the safest route is the one below.",
    steps: ["Open TikTok Ads Manager → Campaign tab.", "Click “Bulk export/import” → export the current campaigns as a sheet.", "In that sheet, change only the rows listed in this file to the values shown here.", "Click “Bulk export/import” → import the edited sheet, and check the preview.", "Come back here and click “I applied it”."] };
}

export type CheckState = "confirmed" | "not_matching" | "waiting" | "cannot_check";
export type Check = { state: CheckState; text: string };

/** Compare an applied change set with the newest synced or uploaded reports. Only says "confirmed" when the data shows it. */
export function verifyItems(platform: Platform, items: ChangeItem[], d: Data, appliedOn: string): Check[] {
  const rows = platform === "google" ? d.google_campaigns ?? [] : platform === "meta" ? d.meta_ads ?? [] : [];
  return items.map((it) => {
    if (it.kind === "negative") return { state: "cannot_check", text: "Negative keywords aren't in the reports Meravo reads. Check the campaign's negative keyword list." };
    const after = rows.filter((r) => str(r, "campaign") === it.campaign && str(r, "date") > appliedOn);
    if (platform === "tiktok") return { state: "cannot_check", text: "TikTok campaign reports aren't synced yet." };
    if (it.kind === "budget") {
      if (platform !== "google") return { state: "cannot_check", text: "Meta's report has no budget column. Check the budget in Ads Manager." };
      const last = after.sort((a, b) => str(a, "date").localeCompare(str(b, "date"))).at(-1);
      if (!last) return { state: "waiting", text: "No report after the apply date yet." };
      const now = num(last, "budget");
      return Math.abs(now - it.to) <= Math.max(0.01, it.to * 0.01) ? { state: "confirmed", text: `Budget is $${now} a day in the ${str(last, "date")} report.` }
        : { state: "not_matching", text: `Budget is $${now} a day in the ${str(last, "date")} report, expected $${it.to}.` };
    }
    const dates = [...new Set(rows.filter((r) => str(r, "date") > appliedOn).map((r) => str(r, "date")))];
    if (!dates.length) return { state: "waiting", text: "No report after the apply date yet." };
    const spent = after.reduce((a, r) => a + num(r, "cost"), 0);
    if (it.to === "paused") return spent > 0 ? { state: "not_matching", text: `Still spent $${Math.round(spent)} after the apply date.` } : { state: "confirmed", text: "No spend since the apply date." };
    return spent > 0 ? { state: "confirmed", text: "Spending again since the apply date." } : { state: "waiting", text: "No spend yet since the apply date." };
  });
}

export type SetState = "to_approve" | "rejected" | "to_apply" | "applied";
export const setState = (decision: string | null | undefined, applied: boolean): SetState =>
  decision === "reject" ? "rejected" : decision === "approve" ? (applied ? "applied" : "to_apply") : "to_approve";

export function describe(it: ChangeItem) {
  if (it.kind === "budget") return `${it.campaign}: daily budget $${it.from} → $${it.to}`;
  if (it.kind === "status") return `${it.campaign}: ${it.to === "paused" ? "pause" : "resume"}`;
  return `${it.campaign}: add negative keyword “${it.keyword}” (${it.match})`;
}
