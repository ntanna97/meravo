import assert from "node:assert/strict";
import { checkPlan, planPacing, planRoom, recentSpend, splitByWeights } from "../../lib/agency/plan.ts";
import { cleanItems, currentBudgets, describe, exportFile, guardItems, proposeFromPacing, setState, stepTowards, verifyItems } from "../../lib/agency/changes.ts";
import { proposeBudgets, proposeNegatives } from "../../lib/agency/propose.ts";
import { onboardingSteps, progress } from "../../lib/agency/onboarding.ts";
import { rankClients } from "../../lib/agency/home.ts";
import { buildReport } from "../../lib/agency/report.ts";
import { sampleData } from "../../lib/skills/sample.ts";
import { buildFeed } from "../../lib/today.ts";

// ---- Media plan ------------------------------------------------------------------------------------------------
const plan = { month: "2026-11", total: 30000, channels: [{ channel: "Meta", budget: 18000 }, { channel: "Google Search", budget: 12000 }], targetRoas: 3, targetCpa: null, targetMer: 5 };
assert.deepEqual(checkPlan(plan), []);
assert.ok(checkPlan({ ...plan, total: 25000 }).some((e) => e.includes("add up")), "channels must add up to the total");
assert.ok(checkPlan({ ...plan, channels: [...plan.channels, { channel: "meta", budget: 0 }] }).some((e) => e.includes("once")), "a channel can't appear twice");
assert.ok(checkPlan({ ...plan, month: "2026-13" }).length > 0);
assert.ok(checkPlan({ ...plan, targetRoas: 0 }).some((e) => e.includes("ROAS")));
assert.ok(checkPlan({ ...plan, channels: [{ channel: "Meta", budget: -5 }, { channel: "G", budget: 30005 }] }).some((e) => e.includes("negative")));
const split = splitByWeights(1000, [{ channel: "A", weight: 1 }, { channel: "B", weight: 1 }, { channel: "C", weight: 1 }, { channel: "Z", weight: 0 }]);
assert.equal(split.reduce((a, c) => a + c.budget, 0), 1000, "whole dollars that add up exactly");
assert.equal(split.length, 3);
assert.deepEqual(splitByWeights(0, [{ channel: "A", weight: 1 }]), []);

// 10 days in: Meta spends $900 a day (over an $18,000 plan), Google $200 a day (under $12,000), TikTok isn't in the plan.
const daily = Array.from({ length: 10 }, (_, i) => `2026-11-${String(i + 1).padStart(2, "0")}`).flatMap((date) => [
  { date, channel: "meta", spend: 900, revenue: 2700 }, { date, channel: "Google Search", spend: 200, revenue: 900 }, { date, channel: "TikTok Ads", spend: 50, revenue: 60 },
]);
const pace = planPacing(plan, [...daily, { date: "2026-10-31", channel: "Meta", spend: 99999, revenue: 0 }]);
assert.equal(pace.elapsed, 10); assert.equal(pace.remaining, 20);
const meta = pace.rows[0], goog = pace.rows[1];
assert.equal(meta.mtd, 9000, "channel names match whatever the case; last month is ignored");
assert.equal(meta.projected, 27000); assert.equal(meta.status, "over"); assert.equal(meta.needed, 450);
assert.equal(goog.status, "under"); assert.equal(goog.needed, 500);
assert.deepEqual(pace.unplanned, ["TikTok Ads"]);
assert.equal(planPacing(plan, []).rows[0].status, "no_data");
assert.equal(planPacing(plan, []).pace, null, "no data = no pace, never 0%");
assert.equal(recentSpend(daily, 30)[0].channel, "meta");
assert.deepEqual(planRoom("meta", pace), { room: -9000, daysLeft: 20 }, "Meta is heading $9,000 over its plan");
assert.equal(planRoom("google", pace)?.room, 6000);
assert.equal(planRoom("tiktok", pace), null, "no TikTok line in the plan = can't be checked");
assert.equal(planRoom("meta", planPacing(plan, [])), null);

// ---- Change sets -----------------------------------------------------------------------------------------------
const { items, errors } = cleanItems([
  { kind: "budget", campaign: " Brand Search ", from: "100", to: 115 },
  { kind: "status", campaign: "Old Promo", to: "paused" },
  { kind: "negative", campaign: "Brand Search", keyword: "[free samples]", match: "exact" },
]);
assert.deepEqual(errors, []);
assert.deepEqual(items[0], { kind: "budget", campaign: "Brand Search", from: 100, to: 115 });
assert.equal((items[2] as { keyword: string }).keyword, "free samples");
assert.ok(cleanItems([]).errors.length && cleanItems("x").errors.length);
assert.ok(cleanItems([{ kind: "budget", campaign: "A", from: 10, to: 10 }]).errors[0].includes("same"));
assert.ok(cleanItems([{ kind: "budget", campaign: "A", from: 10, to: -1 }]).errors.length);
assert.ok(cleanItems([{ kind: "status", campaign: "A", to: "deleted" }]).errors.length);
assert.ok(cleanItems([{ kind: "drop_table", campaign: "A" }]).errors[0].includes("unknown"));
assert.ok(cleanItems([{ kind: "budget", campaign: "", from: 1, to: 2 }]).errors[0].includes("missing"));
assert.ok(cleanItems([{ kind: "status", campaign: "A", to: "paused" }, { kind: "status", campaign: "a", to: "enabled" }]).errors.length, "pause and resume of one campaign in one set");
assert.ok(cleanItems(Array.from({ length: 201 }, (_, i) => ({ kind: "status", campaign: `c${i}`, to: "paused" }))).errors[0].includes("200"));

assert.deepEqual(guardItems(items, { platform: "google", maxDailyPct: 20 }), [], "15% is inside a 20% limit");
assert.equal(guardItems([{ kind: "budget", campaign: "A", from: 100, to: 121 }], { platform: "google", maxDailyPct: 20 }).length, 1);
assert.deepEqual(guardItems([{ kind: "budget", campaign: "A", from: 100, to: 120 }], { platform: "google", maxDailyPct: 20 }), [], "exactly the limit is allowed");
assert.equal(guardItems([{ kind: "budget", campaign: "A", from: 100, to: 70 }], { platform: "google", maxDailyPct: 20 }).length, 1, "cuts are limited too");
assert.equal(guardItems([{ kind: "budget", campaign: "A", from: 0, to: 50 }], { platform: "meta", maxDailyPct: 20 }).length, 1, "a budget from nothing can't be checked");
assert.equal(guardItems([{ kind: "negative", campaign: "A", keyword: "x", match: "exact" }], { platform: "meta", maxDailyPct: 20 }).length, 1);
const overPlan = guardItems([{ kind: "budget", campaign: "A", from: 100, to: 120 }], { platform: "google", maxDailyPct: 20, daysLeft: 20, room: 300 });
assert.equal(overPlan[0].index, -1, "+$20 a day for 20 days = $400, more than the $300 left in the plan");
assert.deepEqual(guardItems([{ kind: "budget", campaign: "A", from: 100, to: 80 }], { platform: "google", maxDailyPct: 20, daysLeft: 20, room: 0 }), [], "a cut never breaks the plan");
assert.equal(stepTowards(100, 200, 20), 120); assert.equal(stepTowards(100, 10, 20), 80); assert.equal(stepTowards(100, 110, 20), 110);

const g = exportFile("google", "Week 46 / pacing!", items);
assert.equal(g.filename, "meravo-google-week-46-pacing.csv");
const lines = g.csv.trim().split("\r\n");
assert.equal(lines[0], "Campaign,Budget,Campaign Status,Keyword,Criterion Type");
assert.equal(lines[1], "Brand Search,115,,,");
assert.equal(lines[2], "Old Promo,,Paused,,");
assert.equal(lines[3], "Brand Search,,,free samples,Campaign Negative Exact");
assert.ok(exportFile("google", "t", [{ kind: "status", campaign: "=HYPERLINK(\"x\"),a", to: "paused" }]).csv.includes("\"'=HYPERLINK(\"\"x\"\"),a\""), "formula-safe and quoted");
assert.equal(exportFile("meta", "t", items).csv.trim().split("\r\n").length, 3, "negatives are left out of a Meta file");
assert.ok(exportFile("meta", "t", items).csv.includes("Old Promo,Paused,"));
assert.ok(exportFile("tiktok", "t", items).steps.length >= 4);
assert.equal(describe(items[0]), "Brand Search: daily budget $100 → $115");

const reports = { google_campaigns: [
  { date: "2026-11-10", campaign: "Brand Search", budget: 100, cost: 95 }, { date: "2026-11-12", campaign: "Brand Search", budget: 115, cost: 110 },
  { date: "2026-11-10", campaign: "Old Promo", budget: 40, cost: 38 }, { date: "2026-11-12", campaign: "Old Promo", budget: 40, cost: 12 },
] };
const checks = verifyItems("google", items, reports, "2026-11-11");
assert.equal(checks[0].state, "confirmed"); assert.equal(checks[1].state, "not_matching", "a paused campaign that still spends"); assert.equal(checks[2].state, "cannot_check");
assert.equal(verifyItems("google", items, reports, "2026-11-12")[0].state, "waiting", "no report after the apply date yet");
assert.equal(verifyItems("google", [{ kind: "budget", campaign: "Brand Search", from: 100, to: 120 }], reports, "2026-11-11")[0].state, "not_matching");
assert.equal(verifyItems("meta", [{ kind: "budget", campaign: "A", from: 1, to: 2 }], {}, "2026-11-11")[0].state, "cannot_check");
assert.equal(verifyItems("tiktok", [{ kind: "status", campaign: "A", to: "paused" }], {}, "2026-11-11")[0].state, "cannot_check");
assert.deepEqual(currentBudgets("google", reports).map((x) => [x.campaign, x.budget]), [["Brand Search", 115], ["Old Promo", 40]]);
assert.equal(currentBudgets("meta", { meta_ads: [{ date: "2026-11-01", campaign: "P", cost: 30 }, { date: "2026-11-01", campaign: "P", cost: 20 }, { date: "2026-11-02", campaign: "P", cost: 70 }] })[0].budget, 60, "Meta: average daily spend stands in for the budget");
assert.deepEqual(proposeFromPacing([{ platform: "Google Ads", campaign: "Brand Search", pace: 1.4, needed: 60 }, { platform: "Google Ads", campaign: "Old Promo", pace: 1, needed: 10 }, { platform: "Meta Ads", campaign: "X", pace: 2, needed: 1 }], "google", reports, 20),
  [{ kind: "budget", campaign: "Brand Search", from: 115, to: 92 }], "only off-pace campaigns of this platform, one safe step at a time");
assert.equal(setState(null, false), "to_approve"); assert.equal(setState("approve", false), "to_apply"); assert.equal(setState("approve", true), "applied"); assert.equal(setState("reject", false), "rejected");

// Proposals from the sample account pass their own guardrails.
const sample = sampleData("00000000-0000-4000-a000-000000000001", "Unit Test Co");
const negs = proposeNegatives(sample);
assert.ok(negs.length > 0 && negs.every((n) => n.kind === "negative" && n.campaign && !/^\[/.test((n as { keyword: string }).keyword)));
assert.deepEqual(cleanItems(negs).errors, []);
for (const p of ["google", "meta"] as const) {
  const b = proposeBudgets(sample, p, 20);
  assert.deepEqual(guardItems(b, { platform: p, maxDailyPct: 20 }), [], `${p} budget proposals stay inside the limit`);
  if (b.length) assert.deepEqual(cleanItems(b).errors, []);
}

// ---- Onboarding, agency home, report ---------------------------------------------------------------------------
const fresh = onboardingSteps({ orgId: "o", connected: 0, realAdFeeds: 0, spendReal: false, salesReal: false, products: 0, productsMissingCost: 0, settingsSaved: false, planApproved: false, auditChecks: 0 });
assert.equal(progress(fresh).done, 0); assert.equal(progress(fresh).next?.key, "access");
const ready = onboardingSteps({ orgId: "o", connected: 0, realAdFeeds: 2, spendReal: true, salesReal: true, products: 4, productsMissingCost: 0, settingsSaved: true, planApproved: true, auditChecks: 4 });
assert.equal(progress(ready).done, 7); assert.equal(progress(ready).next, null);
assert.equal(onboardingSteps({ orgId: "o", connected: 1, realAdFeeds: 0, spendReal: false, salesReal: false, products: 3, productsMissingCost: 1, settingsSaved: false, planApproved: false, auditChecks: 0 }).find((s) => s.key === "costs")?.done, false);

const quiet = { role: "owner", isDemo: false, onboardingDone: 7, onboardingTotal: 7, plan: { total: 100, projected: 100, pace: 1, mtd: 50 }, toApprove: 0, toApply: 0, notMatching: 0, alerts: 0, topAlert: null };
const ranked = rankClients([
  { ...quiet, id: "a", name: "Quiet Co" }, { ...quiet, id: "b", name: "Approve Co", toApprove: 1 }, { ...quiet, id: "c", name: "Mismatch Co", notMatching: 1 },
  { ...quiet, id: "d", name: "Demo", isDemo: true, notMatching: 9 }, { ...quiet, id: "e", name: "New Co", onboardingDone: 2, plan: null },
]);
assert.deepEqual(ranked.map((r) => r.name), ["Mismatch Co", "Approve Co", "New Co", "Quiet Co", "Demo"]);
assert.equal(ranked[3].next.text, "Nothing waiting"); assert.ok(ranked[2].next.text.startsWith("Onboarding 2 of 7"));

const week = Array.from({ length: 14 }, (_, i) => `2026-11-${String(i + 1).padStart(2, "0")}`).flatMap((date, i) => [{ date, channel: "Meta", spend: i < 7 ? 100 : 200, revenue: i < 7 ? 300 : 500 }]);
const rep = buildReport({ channelDaily: week, storeDaily: week.map((r) => ({ date: r.date, revenue: 1000 })), pace: null, changes: ["Brand Search: pause"], next: [] })!;
assert.deepEqual(rep.week, { from: "2026-11-08", to: "2026-11-14" });
assert.equal(rep.figures[0].value, "$1,400"); assert.equal(rep.figures[0].hint, "+100% on the week before");
assert.equal(rep.figures[2].value, "5.00×"); assert.equal(rep.channels[0].roas, 2.5); assert.equal(rep.plan, null);
assert.equal(buildReport({ channelDaily: [], storeDaily: [], pace: null, changes: [], next: [] }), null, "no data = no report, never an empty one");

// Today: an owner decides, a member waits; a mismatch is the most urgent.
const baseFacts = { orgId: "o", today: "2026-11-12", ideas: [], tests: [], creators: [], reviewQueue: null, missingCostProducts: [], unmatchedSalesNames: 0, feeMissingWithOrders: false, unverifiedClaims: [], failures: [] };
const ag = { toApprove: [{ id: "s1", title: "Week 46", n: 3 }], toApply: [{ id: "s2", title: "Negatives" }], notMatching: [{ id: "s3", title: "Old" }], planMissing: true, planDraft: false };
const asOwner = buildFeed({ ...baseFacts, agency: { ...ag, owner: true } });
assert.deepEqual(asOwner.map((i) => i.key), ["change-approve-s1", "change-mismatch-s3", "change-apply-s2", "plan-missing"]);
assert.equal(asOwner[0].group, "decide");
const asMember = buildFeed({ ...baseFacts, agency: { ...ag, owner: false, planDraft: true } });
assert.equal(asMember.find((i) => i.key === "change-approve-s1")?.group, "do");
assert.ok(!asMember.some((i) => i.key === "plan-approve"), "only owners are asked to approve a plan");
assert.deepEqual(buildFeed(baseFacts), [], "no agency facts = no agency items");

console.log("agency: ok");
