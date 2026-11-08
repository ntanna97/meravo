// Account-level skills: CPA diagnostics, benchmarks, bid strategy, account structure, weekly summary, report narrative.
import type { Data } from "../registry.ts";
import type { Finding, Row, SkillResult } from "../types.ts";
import { byDate, cpa, ctr, cvr, div, fmt, groupBy, mean, num, roas, sd, short, str, totals, type Totals } from "../util.ts";
import { anomalies, dailyRows, pacing } from "./ops.ts";
import { fatigue } from "./meta.ts";
import { cannibalization } from "./google.ts";

const shift = (d: string, n: number) => new Date(Date.parse(d) + n * 86_400_000).toISOString().slice(0, 10);
function periods(rows: Row[], len: number) {
  const last = rows.map((r) => str(r, "date")).sort().at(-1) ?? "";
  const now = rows.filter((r) => str(r, "date") > shift(last, -len));
  const prev = rows.filter((r) => str(r, "date") > shift(last, -2 * len) && str(r, "date") <= shift(last, -len));
  return { last, now, prev };
}
const key = (r: Row) => `${str(r, "platform")}\u0001${str(r, "campaign")}`;
const pct = (a: number | null, b: number | null) => (a !== null && b ? a / b - 1 : 0);

// ---- CPA diagnostics ---------------------------------------------------------------------------
export function cpaDiagnostics(d: Data): SkillResult {
  const rows = dailyRows(d);
  if (!rows.length) return { summary: "No campaign data yet.", kpis: [], findings: [], blocks: [] };
  const { now, prev } = periods(rows, 7);
  const A = totals(now), B = totals(prev);
  const cpaNow = cpa(A) ?? 0, cpaPrev = cpa(B) ?? 0;
  // Extra cost this week vs last week's efficiency, split by campaign
  const camps = [...new Set(rows.map(key))].map((k) => {
    const n = totals(now.filter((r) => key(r) === k)), p = totals(prev.filter((r) => key(r) === k));
    const [platform, campaign] = k.split("\u0001");
    const excess = n.cost - n.conversions * cpaPrev;
    const shareNow = n.cost / (A.cost || 1), sharePrev = p.cost / (B.cost || 1);
    // CPA = CPM / (1000 · CTR · CVR): split the change in log CPA into its three parts
    const lr = (a: number | null, b: number | null) => (a && b ? Math.log(a / b) : 0);
    const parts = { cpm: lr(div(n.cost, n.impressions), div(p.cost, p.impressions)), ctr: -lr(ctr(n), ctr(p)), cvr: -lr(cvr(n), cvr(p)) };
    return { platform, campaign, n, p, excess, parts, mix: shareNow - sharePrev, cpaN: cpa(n), cpaP: cpa(p) };
  });
  // Each campaign's own deterioration: what its conversions cost now vs at its own CPA last week.
  const inc = (c: (typeof camps)[number]) => (c.cpaN !== null && c.cpaP !== null ? Math.max(0, (c.cpaN - c.cpaP) * c.n.conversions) : 0);
  const rising = camps.filter((c) => (c.cpaN ?? 0) > (c.cpaP ?? Infinity) * 1.1);
  const totalExcess = Math.max(1, camps.reduce((a, c) => a + inc(c), 0));
  const cause = (c: (typeof camps)[number]) => {
    const [k] = Object.entries(c.parts).sort((a, b) => b[1] - a[1])[0];
    return k === "cpm" ? { factor: "Auction / bids", fix: "Costs per view or click rose: check Auction insights for a new competitor, recent bid or budget changes, and lost Quality Score." }
      : k === "ctr" ? { factor: "Creative / audience fatigue", fix: "Fewer people click: rotate creative (see Creative fatigue) and check frequency." }
      : { factor: "Conversion rate", fix: "Clicks stopped turning into sales: check tracking tags first, then the landing page, checkout and stock." };
  };
  const ranked = rising.map((c) => ({ c, share: inc(c) / totalExcess, ...cause(c) })).sort((a, b) => b.share - a.share);
  const mixMoves = camps.filter((c) => Math.abs(c.mix) > 0.05);
  return {
    summary: `Cost per conversion is ${fmt(cpaNow, "usd2")} this week vs ${fmt(cpaPrev, "usd2")} last week (${pct(cpaNow, cpaPrev) >= 0 ? "+" : ""}${fmt(pct(cpaNow, cpaPrev), "pct")}). ${ranked[0] ? `The biggest driver is ${ranked[0].c.campaign} (${ranked[0].factor.toLowerCase()}), behind about ${fmt(ranked[0].share, "pct")} of the increase.` : "No single campaign stands out."}`,
    kpis: [
      { label: "CPA this week", value: fmt(cpaNow, "usd2"), tone: cpaNow > cpaPrev * 1.15 ? "bad" : undefined },
      { label: "Last week", value: fmt(cpaPrev, "usd2") },
      { label: "Change", value: `${pct(cpaNow, cpaPrev) >= 0 ? "+" : ""}${fmt(pct(cpaNow, cpaPrev), "pct")}` },
      { label: "Campaigns driving it", value: String(ranked.length) },
    ],
    findings: [
      ...ranked.map((r): Finding => ({ severity: r.share > 0.3 ? "high" : "medium", title: `${r.c.campaign} (${r.c.platform}): ${r.factor}`, detail: `CPA ${fmt(r.c.cpaP, "usd2")} → ${fmt(r.c.cpaN, "usd2")}. ${r.fix}`, impact: `${fmt(r.share, "pct")} of the increase` })),
      ...mixMoves.map((m): Finding => ({ severity: "low", title: `Budget moved ${m.mix > 0 ? "toward" : "away from"} ${m.campaign}`, detail: `Its share of spend went ${m.mix > 0 ? "up" : "down"} ${fmt(Math.abs(m.mix), "pct")} points. Account CPA moves with the mix even when no campaign changed.` })),
    ],
    blocks: [
      { kind: "table", title: "What changed in each campaign (this week vs last)", columns: [
        { key: "campaign", label: "Campaign" }, { key: "cpa", label: "CPA change", format: "pct" }, { key: "cpm", label: "Cost per 1,000 views", format: "pct" },
        { key: "ctr", label: "Click rate", format: "pct" }, { key: "cvr", label: "Conversion rate", format: "pct" }, { key: "share", label: "Spend share now", format: "pct" }],
        rows: camps.map((c) => ({ campaign: `${c.campaign} (${c.platform.replace(" Ads", "")})`, cpa: pct(c.cpaN, c.cpaP), cpm: pct(div(c.n.cost, c.n.impressions), div(c.p.cost, c.p.impressions)), ctr: pct(ctr(c.n), ctr(c.p)), cvr: pct(cvr(c.n), cvr(c.p)), share: c.n.cost / (A.cost || 1) })) },
      { kind: "bar", title: "Share of the CPA increase by campaign", format: "pct", items: ranked.map((r) => ({ label: r.c.campaign, value: Math.min(1, r.share), sub: r.factor, tone: "bad" })) },
    ],
  };
}

// ---- Benchmarks -----------------------------------------------------------------------------------
// Approximate public 2025–26 averages for beauty & personal-care ecommerce. Replace with Meravo's pooled
// client benchmarks once there are enough brands.
const BENCH: Record<string, { ctr: number; cpc: number; cvr: number; cpa: number; roas: number; cpm: number }> = {
  "Google Search": { ctr: 0.062, cpc: 1.6, cvr: 0.038, cpa: 42, roas: 3.0, cpm: 99 },
  "Performance Max": { ctr: 0.012, cpc: 1.1, cvr: 0.025, cpa: 44, roas: 2.8, cpm: 13 },
  "Meta": { ctr: 0.012, cpc: 1.1, cvr: 0.024, cpa: 46, roas: 2.1, cpm: 13 },
};
export function benchmarks(d: Data): SkillResult {
  const groups: [string, Totals][] = [
    ["Google Search", totals((d.google_campaigns ?? []).filter((r) => str(r, "campaign_type") === "Search"))],
    ["Performance Max", totals((d.google_campaigns ?? []).filter((r) => /performance max/i.test(str(r, "campaign_type"))))],
    ["Meta", totals(d.meta_ads ?? [])],
  ].filter(([, t]) => (t as Totals).cost > 0) as [string, Totals][];
  const monthly = groups.reduce((a, [, t]) => a + t.cost, 0) / 3;
  // Small accounts pay more per result: loosen the bar 10% under $25K/mo, tighten 5% over $150K/mo
  const adj = monthly < 25000 ? 1.1 : monthly > 150000 ? 0.95 : 1;
  const metrics = [
    { k: "ctr", label: "Click rate", f: "pct" as const, good: "high" },
    { k: "cpc", label: "Cost per click", f: "usd2" as const, good: "low" },
    { k: "cvr", label: "Conversion rate", f: "pct" as const, good: "high" },
    { k: "cpa", label: "Cost per sale", f: "usd2" as const, good: "low" },
    { k: "roas", label: "ROAS", f: "x" as const, good: "high" },
  ] as const;
  const val = (t: Totals, k: string) => k === "ctr" ? ctr(t) : k === "cpc" ? div(t.cost, t.clicks) : k === "cvr" ? cvr(t) : k === "cpa" ? cpa(t) : roas(t);
  const rows = groups.flatMap(([g, t]) => metrics.map((m) => {
    const b0 = BENCH[g][m.k];
    const b = m.good === "low" ? b0 * adj : b0 / adj;
    const v = val(t, m.k) ?? 0;
    const gap = m.good === "high" ? v / b - 1 : b / v - 1; // positive = better than benchmark
    return { g, m, v, b, gap };
  }));
  const behind = rows.filter((r) => r.gap < -0.15).sort((a, b) => a.gap - b.gap);
  const ahead = rows.filter((r) => r.gap > 0.15);
  const root = (g: string) => {
    const r = rows.filter((x) => x.g === g);
    const c = r.find((x) => x.m.k === "ctr")!, v = r.find((x) => x.m.k === "cvr")!, p = r.find((x) => x.m.k === "cpc")!;
    const ro = r.find((x) => x.m.k === "roas")!;
    return v.gap < -0.15 && c.gap >= -0.05 ? "people click but don't buy: a landing page or offer problem, not the ads"
      : c.gap < -0.15 ? "the ads aren't earning clicks: creative and targeting"
      : p.gap < -0.15 ? "you pay more per click: Quality Score and competition"
      : v.gap < -0.15 ? "fewer clicks turn into sales: landing page and checkout"
      : ro.gap < -0.15 ? "clicks and conversion are normal, so it's order value or tracking: check revenue is being sent with each purchase, and your average order value" : "";
  };
  return {
    summary: `Against beauty & personal-care benchmarks (adjusted for a ${fmt(monthly, "usd")}/mo account), you're behind on ${behind.length} metrics and ahead on ${ahead.length}. ${behind[0] ? `The biggest gap is ${behind[0].m.label.toLowerCase()} on ${behind[0].g}: ${root(behind[0].g) || "see below"}.` : ""}`,
    kpis: groups.map(([g, t]) => ({ label: `${g} ROAS`, value: fmt(roas(t), "x"), hint: `Benchmark ${fmt(BENCH[g].roas / adj, "x")}`, tone: (roas(t) ?? 0) >= BENCH[g].roas / adj ? "good" as const : "bad" as const })),
    findings: [
      ...[...new Set(behind.map((b) => b.g))].map((g) => ({ severity: "high" as const, title: `${g} is behind on ${behind.filter((b) => b.g === g).map((b) => b.m.label.toLowerCase()).join(", ")}`, detail: `Likely root cause: ${root(g) || "mixed signals"}.` })),
      ...ahead.slice(0, 3).map((a) => ({ severity: "low" as const, title: `${a.g}: ${a.m.label.toLowerCase()} is ${fmt(a.gap, "pct")} better than benchmark`, detail: "A strength to protect; it's the reason other gaps cost you less than they would." })),
    ],
    blocks: [
      { kind: "table", title: "You vs benchmark", columns: [{ key: "g", label: "Channel" }, { key: "metric", label: "Metric" }, { key: "you", label: "You" }, { key: "bench", label: "Benchmark" }, { key: "gap", label: "Better (+) / worse (−)", format: "pct" }],
        rows: rows.map((r) => ({ g: r.g, metric: r.m.label, you: fmt(r.v, r.m.f), bench: fmt(r.b, r.m.f), gap: r.gap })) },
      { kind: "text", title: "Where these benchmarks come from", body: ["Approximate public averages for beauty & personal-care ecommerce (2025–26 industry reports), adjusted for account size. They're a starting bar, not a target. Once Meravo has enough brands, these become pooled benchmarks from real accounts like yours."] },
    ],
  };
}

// ---- Bid strategy ---------------------------------------------------------------------------------
export function bidStrategy(d: Data): SkillResult {
  const camps = [...groupBy(d.google_campaigns ?? [], (r) => str(r, "campaign")).entries()].map(([name, rs]) => {
    const days = byDate(rs);
    const last30 = days.slice(-30);
    const t = totals(rs), t30 = { cost: last30.reduce((a, x) => a + x.cost, 0), conversions: last30.reduce((a, x) => a + x.conversions, 0), revenue: last30.reduce((a, x) => a + x.revenue, 0), clicks: last30.reduce((a, x) => a + x.clicks, 0), impressions: 0 };
    const weekly = Array.from({ length: Math.floor(days.length / 7) }, (_, i) => totals(days.slice(i * 7, i * 7 + 7) as unknown as Row[]));
    const wcpa = weekly.map((w) => cpa(w)).filter((x): x is number => x !== null);
    const cpaVar = mean(wcpa) ? sd(wcpa) / mean(wcpa) : 0;
    const aovs = days.filter((x) => x.conversions > 0).map((x) => x.revenue / x.conversions);
    const aovVar = mean(aovs) ? sd(aovs) / mean(aovs) : 0;
    return { name, type: str(rs[0], "campaign_type"), bid: str(rs[0], "bid_strategy"), conv30: t30.conversions, cpa30: cpa(t30), roas30: roas(t30), cvr30: cvr(t30), cpaVar, aovVar, t };
  });
  const acc = cpa(totals(d.google_campaigns ?? [])) ?? 40;
  const rec = (c: (typeof camps)[number]) => {
    if (/brand/i.test(c.name) && !/nb|non.?brand/i.test(c.name)) return { s: c.bid || "Manual CPC", target: "Keep it", why: "Brand searches convert well under any strategy. Keep bids low and watch impression share (aim for 90%+); automated bidding here mostly inflates CPCs." };
    if ((c.cpa30 ?? 0) > acc * 2.5) return { s: "Maximize conversions", target: "No target until fixed", why: `CPA ${fmt(c.cpa30, "usd2")} is ${((c.cpa30 ?? 0) / acc).toFixed(1)}× the account average: fix the keywords and negatives first (see Wasted spend), then let it bid for conversions without a target.` };
    if (/performance max/i.test(c.type)) return { s: "Maximize conversion value + target ROAS", target: `tROAS ${fmt((c.roas30 ?? 0) * 0.9, "x")}`, why: "PMax needs a value goal; start the target 10% under the last 30 days so it doesn't throttle." };
    if (c.conv30 < 15) return { s: "Manual CPC (enhanced)", target: `Max CPC ${fmt((c.cpa30 ?? 40) * (c.cvr30 ?? 0.03), "usd2")}`, why: `${Math.round(c.conv30)} conversions in 30 days: too few for automated bidding to learn (needs ~15–30).` };
    if (c.conv30 < 30) return { s: "Maximize conversions", target: "No target yet", why: `${Math.round(c.conv30)} conversions/30 days: enough to automate, not enough for a target. Add a target CPA once it passes 30.` };
    if (c.aovVar > 0.3 && c.conv30 >= 50) return { s: "Target ROAS", target: `tROAS ${fmt((c.roas30 ?? 0) * 0.9, "x")}`, why: `Order values vary a lot (±${fmt(c.aovVar, "pct")}), so bidding on value beats bidding on count.` };
    return { s: "Target CPA", target: `tCPA ${fmt((c.cpa30 ?? 0) * 1.1, "usd2")}`, why: `${Math.round(c.conv30)} conversions/30 days with ${c.cpaVar > 0.3 ? "jumpy" : "steady"} weekly CPA. Start 10% above recent CPA, tighten 5–10% every two weeks.` };
  };
  const kind = (s: string) => /roas/i.test(s) ? "roas" : /target cpa/i.test(s) ? "tcpa" : /maximize conv/i.test(s) ? "maxconv" : /click/i.test(s) ? "clicks" : /manual/i.test(s) ? "manual" : s.toLowerCase();
  const rows = camps.map((c) => ({ c, r: rec(c), change: kind(c.bid) !== kind(rec(c).s) }));
  const changes = rows.filter((x) => x.change);
  return {
    summary: `${changes.length} of ${rows.length} Google campaigns should change bid strategy. ${changes[0] ? `Start with ${changes[0].c.name}: switch it to ${changes[0].r.s} (${changes[0].r.target}).` : ""} Change one campaign at a time and allow two weeks of learning.`,
    kpis: [
      { label: "Campaigns reviewed", value: String(rows.length) },
      { label: "Need a change", value: String(changes.length), tone: changes.length ? "bad" : "good" },
      { label: "Expected learning dip", value: "10–20%", hint: "For about 1–2 weeks after each switch" },
    ],
    findings: changes.map(({ c, r }, i) => ({ severity: i === 0 ? "high" : "medium", title: `${c.name}: ${c.bid} → ${r.s}`, detail: `${r.why} Set: ${r.target}. ${i === 0 ? "Do this first, this week." : `Then week ${1 + i * 2}.`}` })),
    blocks: [
      { kind: "table", title: "Campaign by campaign", columns: [{ key: "name", label: "Campaign" }, { key: "conv", label: "Conv. (30d)", format: "num" }, { key: "cpa", label: "CPA (30d)", format: "usd2" }, { key: "var", label: "Weekly CPA swing", format: "pct" }, { key: "now", label: "Now" }, { key: "rec", label: "Recommended" }, { key: "target", label: "Starting target" }],
        rows: rows.map(({ c, r }) => ({ name: c.name, conv: c.conv30, cpa: c.cpa30, var: c.cpaVar, now: c.bid, rec: r.s, target: r.target })) },
      { kind: "text", title: "Thresholds used", body: ["Under 15 conversions a month: manual CPC. 15–30: Maximize conversions. 30+: Target CPA. 50+ with order values that vary more than 30%: Target ROAS. Performance Max: always value-based.", "Transition plan: one campaign every two weeks, never during a sale, and don't judge a switch in its first 7 days."] },
    ],
  };
}

// ---- Account structure ------------------------------------------------------------------------------
export function accountStructure(d: Data): SkillResult {
  const g = [...groupBy(d.google_campaigns ?? [], (r) => str(r, "campaign")).entries()].map(([name, rs]) => {
    const days = byDate(rs);
    const t = totals(rs);
    return { platform: "Google Ads", name, units: 1, budget: num(rs[0], "budget"), conv30: days.slice(-30).reduce((a, x) => a + x.conversions, 0), cpa: cpa(t) ?? 0, bid: str(rs[0], "bid_strategy") };
  });
  const metaSets = [...groupBy(d.meta_ads ?? [], (r) => str(r, "campaign")).entries()].map(([name, rs]) => {
    const sets = [...groupBy(rs, (r) => str(r, "ad_set")).entries()].map(([s, x]) => ({ s, weekly: byDate(x).slice(-7).reduce((a, y) => a + y.conversions, 0), ads: new Set(x.map((y) => str(y, "ad"))).size }));
    const t = totals(rs);
    const days = byDate(rs);
    return { platform: "Meta Ads", name, units: sets.length, sets, budget: (days.slice(-7).reduce((a, x) => a + x.cost, 0)) / 7, conv30: days.slice(-30).reduce((a, x) => a + x.conversions, 0), cpa: cpa(t) ?? 0, bid: "" };
  });
  const findings: Finding[] = [];
  for (const c of g) {
    if (c.conv30 < 30 && /target|maximize conv/i.test(c.bid)) findings.push({ severity: "medium", title: `${c.name} is too thin for its bidding`, detail: `${Math.round(c.conv30)} conversions in 30 days. Merge it with a similar campaign or use a shared (portfolio) bid strategy.` });
    if (c.budget < c.cpa * 3) findings.push({ severity: "medium", title: `${c.name}'s daily budget is under 3× its CPA`, detail: `${fmt(c.budget, "usd")}/day vs ${fmt(c.cpa, "usd")} CPA: it can only win a couple of sales before running out, which starves the algorithm.` });
  }
  const { conflicts } = cannibalization(d);
  if (conflicts.length) findings.push({ severity: "medium", title: "Overlapping Google campaigns", detail: `${conflicts.length} searches trigger two of your campaigns. Separate them with negatives so each search has one home.` });
  for (const m of metaSets) {
    const weekBudget = m.budget * 7;
    const ideal = Math.max(1, Math.floor(weekBudget / (50 * (m.cpa || 40))));
    if (m.units > ideal) findings.push({ severity: m.units >= ideal + 2 ? "high" : "medium", title: `${m.name}: ${m.units} ad sets, budget supports ${ideal}`, detail: `Each ad set needs ~50 purchases a week to exit learning; at ${fmt(m.cpa, "usd")} per purchase this budget supports ${ideal}. Merge ${m.sets.sort((a, b) => a.weekly - b.weekly).slice(0, m.units - ideal).map((s) => `"${s.s}"`).join(", ")} into the strongest ad set.` });
  }
  const searchCamps = g.filter((c) => !/pmax|performance/i.test(c.name));
  const brandSep = searchCamps.some((c) => /brand/i.test(c.name) && !/nb/i.test(c.name));
  if (!brandSep) findings.push({ severity: "high", title: "Brand and non-brand searches share a campaign", detail: "Brand searches are cheap and convert well; mixed in, they hide how non-brand really performs. Give brand its own campaign." });
  if (g.some((c) => /pmax/i.test(c.name))) findings.push({ severity: "low", title: "Exclude brand terms from Performance Max", detail: "Otherwise PMax claims brand searches your Brand campaign would win anyway, flattering its ROAS. Add a brand exclusion list." });
  return {
    summary: `${findings.filter((f) => f.severity !== "low").length} structure problems across ${g.length} Google campaigns and ${metaSets.length} Meta campaigns. ${findings[0]?.title ?? ""}.`,
    kpis: [
      { label: "Google campaigns", value: String(g.length), hint: `${g.filter((c) => c.conv30 < 30).length} under 30 conv./mo` },
      { label: "Meta ad sets", value: String(metaSets.reduce((a, m) => a + m.units, 0)), hint: `${metaSets.reduce((a, m) => a + m.sets.filter((s) => s.weekly < 50).length, 0)} under 50 purchases/wk` },
      { label: "Issues", value: String(findings.length) },
    ],
    findings: findings.sort((a, b) => ["high", "medium", "low"].indexOf(a.severity) - ["high", "medium", "low"].indexOf(b.severity)),
    blocks: [
      { kind: "table", title: "Structure map", columns: [{ key: "platform", label: "Platform" }, { key: "name", label: "Campaign" }, { key: "units", label: "Ad sets / groups", format: "num" }, { key: "budget", label: "Daily budget", format: "usd" }, { key: "conv30", label: "Conv. (30d)", format: "num" }, { key: "cpa", label: "CPA", format: "usd2" }],
        rows: [...g, ...metaSets].map((c) => ({ platform: c.platform, name: c.name, units: c.units, budget: c.budget, conv30: c.conv30, cpa: c.cpa })) },
      { kind: "text", title: "Recommended structure", body: ["Google: Brand (exact + phrase) · one Search campaign per product line with themed ad groups · one Performance Max with brand excluded · negatives keep each search in one place.", "Meta: one prospecting campaign with as few ad sets as the budget can feed (Advantage+ or broad + one interest test) · one retargeting campaign split by recency (0–7 days, 8–30 days).", "Migration: build the new structure alongside, move budget over in 2–3 steps across two weeks, keep the old campaigns paused (not deleted) so history isn't lost."] },
    ],
  };
}

// ---- Weekly summary + report narrative ------------------------------------------------------------
function periodSummary(d: Data, len: number) {
  const rows = dailyRows(d);
  const { last, now, prev } = periods(rows, len);
  const A = totals(now), B = totals(prev);
  const four = rows.filter((r) => str(r, "date") > shift(last, -35) && str(r, "date") <= shift(last, -7));
  const F = totals(four);
  const camps = [...new Set(rows.map(key))].map((k) => {
    const [platform, campaign] = k.split("\u0001");
    const n = totals(now.filter((r) => key(r) === k)), p = totals(prev.filter((r) => key(r) === k));
    return { platform, campaign, n, p, dCpa: pct(cpa(n), cpa(p)), dRev: n.revenue - p.revenue };
  });
  return { last, A, B, F, camps };
}

export function weeklySummary(d: Data): SkillResult {
  const { last, A, B, F, camps } = periodSummary(d, 7);
  if (!A.cost) return { summary: "No campaign data yet.", kpis: [], findings: [], blocks: [] };
  const an = anomalies(d).filter((a) => (a.metric === "cpc" && a.change > 0) || (a.metric === "cvr" && a.change < 0));
  const fat = fatigue(d.meta_ads ?? []).filter((f) => f.status === "Rotate now");
  const pace = pacing(d).filter((p) => p.pace > 1.05 || p.pace < 0.9);
  const wins = camps.filter((c) => c.n.conversions >= 10 && c.dCpa < -0.1).sort((a, b) => a.dCpa - b.dCpa);
  const issues: Finding[] = [
    ...an.slice(0, 2).map((a) => ({ severity: "high" as const, title: `${a.label} ${a.change > 0 ? "up" : "down"} ${fmt(Math.abs(a.change), "pct")} on ${a.campaign}`, detail: a.why })),
    ...fat.slice(0, 2).map((f) => ({ severity: "high" as const, title: `Rotate "${f.ad}" (${f.set})`, detail: `Click rate down ${fmt(f.ctrDrop, "pct")} from its best week at frequency ${f.freq.toFixed(1)}. Swap in fresh creative by midweek.` })),
    ...pace.slice(0, 2).map((p) => ({ severity: "medium" as const, title: `${p.campaign} is ${p.pace > 1 ? "over" : "under"}pacing (${fmt(p.pace, "pct")})`, detail: `Set the daily budget to ${fmt(p.needed, "usd")} to land on ${fmt(p.budget, "usd")}.` })),
  ];
  const winF = wins.slice(0, 3).map((w) => ({ severity: "low" as const, title: `Win: ${w.campaign} CPA down ${fmt(Math.abs(w.dCpa), "pct")}`, detail: `${fmt(cpa(w.p), "usd2")} → ${fmt(cpa(w.n), "usd2")} on ${w.n.conversions} conversions. If it holds another week, give it 10–20% more budget.` }));
  const ch = (a: number | null, b: number | null) => `${pct(a, b) >= 0 ? "+" : ""}${fmt(pct(a, b), "pct")}`;
  return {
    summary: `Week to ${short(last)}: ${fmt(A.cost, "usd")} spent (${ch(A.cost, B.cost)} vs last week) for ${fmt(A.conversions, "num")} conversions at ${fmt(cpa(A), "usd2")} CPA (${ch(cpa(A), cpa(B))}) and ${fmt(roas(A), "x")} ROAS. ${issues.length ? `${issues.length} things need attention. First: ${issues[0].title}.` : "Nothing urgent."}`,
    kpis: [
      { label: "Spend", value: fmt(A.cost, "usd"), hint: `${ch(A.cost, B.cost)} vs last wk · ${ch(A.cost, F.cost / 4)} vs 4-wk avg` },
      { label: "Conversions", value: fmt(A.conversions, "num"), hint: `${ch(A.conversions, B.conversions)} vs last wk` },
      { label: "CPA", value: fmt(cpa(A), "usd2"), hint: `${ch(cpa(A), cpa(B))} vs last wk · ${ch(cpa(A), cpa(F))} vs 4-wk avg`, tone: (cpa(A) ?? 0) > (cpa(B) ?? 0) * 1.1 ? "bad" : undefined },
      { label: "ROAS", value: fmt(roas(A), "x"), hint: `${ch(roas(A), roas(B))} vs last wk` },
    ],
    findings: [...issues, ...winF],
    blocks: [
      { kind: "text", title: "This week in brief", body: [
        `Spend ${fmt(A.cost, "usd")}, ${fmt(A.conversions, "num")} conversions, ${fmt(A.revenue, "usd")} revenue. Against the 4-week average, CPA is ${ch(cpa(A), cpa(F))} and ROAS ${ch(roas(A), roas(F))}.`,
        issues.length ? `Top priorities for the week: ${issues.slice(0, 3).map((i, k) => `(${k + 1}) ${i.title}`).join("; ")}.` : "No urgent issues; use the week to test new creative.",
        wins.length ? `Worth scaling: ${wins.slice(0, 2).map((w) => w.campaign).join(" and ")}.` : "",
      ].filter(Boolean) },
      { kind: "table", title: "Campaigns, this week vs last", columns: [{ key: "c", label: "Campaign" }, { key: "spend", label: "Spend", format: "usd" }, { key: "conv", label: "Conv.", format: "num" }, { key: "cpa", label: "CPA", format: "usd2" }, { key: "d", label: "CPA change", format: "pct" }, { key: "roas", label: "ROAS", format: "x" }],
        rows: camps.sort((a, b) => b.n.cost - a.n.cost).map((c) => ({ c: `${c.campaign} (${c.platform.replace(" Ads", "")})`, spend: c.n.cost, conv: c.n.conversions, cpa: cpa(c.n), d: c.dCpa, roas: roas(c.n) })) },
    ],
  };
}

export function reportNarrative(d: Data): SkillResult {
  const { last, A, B, camps } = periodSummary(d, 30);
  if (!A.cost) return { summary: "No campaign data yet.", kpis: [], findings: [], blocks: [] };
  const up = (a: number | null, b: number | null) => pct(a, b) >= 0;
  const cpaCh = pct(cpa(A), cpa(B));
  const best = [...camps].filter((c) => c.n.conversions > 20).sort((a, b) => (roas(b.n) ?? 0) - (roas(a.n) ?? 0))[0];
  const drag = [...camps].filter((c) => c.n.cost > A.cost * 0.08).sort((a, b) => (roas(a.n) ?? 0) - (roas(b.n) ?? 0))[0];
  const driver = [...camps].sort((a, b) => Math.abs(b.dRev) - Math.abs(a.dRev))[0];
  const fat = fatigue(d.meta_ads ?? []).filter((f) => f.status !== "Healthy" && f.status !== "Too new");
  const para = [
    `The last 30 days (to ${short(last)}) delivered ${fmt(A.conversions, "num")} conversions at ${fmt(cpa(A), "usd2")} each, ${Math.abs(cpaCh) < 0.02 ? "in line with" : `${fmt(Math.abs(cpaCh), "pct")} ${up(cpa(A), cpa(B)) ? "above" : "below"}`} the month before, on ${fmt(A.cost, "usd")} of spend and ${fmt(roas(A), "x")} return on ad spend.`,
    driver ? `The biggest mover was ${driver.campaign}, where revenue ${driver.dRev >= 0 ? "grew" : "fell"} by ${fmt(Math.abs(driver.dRev), "usd")}.` : "",
    best ? `${best.campaign} remains the strongest performer at ${fmt(roas(best.n), "x")}.` : "",
    drag && drag !== best ? `${drag.campaign} is the weak spot at ${fmt(roas(drag.n), "x")} on ${fmt(drag.n.cost / A.cost, "pct")} of spend${fat.length ? `, and ${fat.length} Meta ads are showing creative fatigue` : ""}.` : "",
    `Next month we will ${drag ? `rework ${drag.campaign}` : "hold the current mix"}${fat.length ? ", refresh the tiring creative" : ""} and move budget toward ${best?.campaign ?? "the best performers"}.`,
  ].filter(Boolean).join(" ");
  return {
    summary: "Here's the executive summary for the top of your report. It's built from your numbers with fixed sentence patterns; an AI-written version that matches your client's tone comes with Meravo's AI step.",
    kpis: [
      { label: "Conversions", value: fmt(A.conversions, "num"), hint: `${up(A.conversions, B.conversions) ? "+" : ""}${fmt(pct(A.conversions, B.conversions), "pct")} vs prior 30 days` },
      { label: "CPA", value: fmt(cpa(A), "usd2"), hint: `${cpaCh >= 0 ? "+" : ""}${fmt(cpaCh, "pct")}`, tone: cpaCh > 0.05 ? "bad" : cpaCh < -0.05 ? "good" : undefined },
      { label: "ROAS", value: fmt(roas(A), "x") },
      { label: "Spend", value: fmt(A.cost, "usd") },
    ],
    findings: [],
    blocks: [
      { kind: "text", title: "Executive summary (copy into your report)", body: [para] },
      { kind: "text", title: "Key wins", body: camps.filter((c) => c.n.conversions > 20 && c.dCpa < -0.05).map((c) => `${c.campaign}: CPA ${fmt(cpa(c.p), "usd2")} → ${fmt(cpa(c.n), "usd2")}.`).slice(0, 3).concat(camps.some((c) => c.n.conversions > 20 && c.dCpa < -0.05) ? [] : ["No campaign improved CPA by 5%+ this period."]) },
      { kind: "text", title: "Watch-outs, with context", body: camps.filter((c) => c.n.cost > A.cost * 0.05 && c.dCpa > 0.1).map((c) => `${c.campaign}: CPA up ${fmt(c.dCpa, "pct")} to ${fmt(cpa(c.n), "usd2")}. ${c.platform === "Meta Ads" ? "Likely creative fatigue; new creative is being briefed." : "Costs per click rose; bids and search terms are being reviewed."}`).slice(0, 3) },
    ],
    downloads: [{ name: "Summary as text", filename: "report-summary.csv", rows: [{ Summary: para }] }],
  };
}
