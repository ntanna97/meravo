// Meta skills: account audit, creative fatigue, frequency caps, audience overlap.
import type { Data } from "../registry.ts";
import type { Finding, Row, SkillResult } from "../types.ts";
import { byDate, cpa, ctr, div, fmt, groupBy, mean, num, roas, short, slope, str, totals } from "../util.ts";

type Fatigue = {
  set: string; ad: string; days: number; status: "Rotate now" | "Rotate next week" | "Healthy" | "Too new";
  ctrNow: number; ctrPeak: number; ctrDrop: number; cpmRise: number; freq: number; spend7: number; weekly: (number | null)[];
};
export function fatigue(rows: Row[]): Fatigue[] {
  return [...groupBy(rows, (r) => `${str(r, "ad_set")}\u0001${str(r, "ad")}`).entries()].map(([k, rs]) => {
    const [set, ad] = k.split("\u0001");
    const days = byDate(rs).map((d, i) => ({ ...d, freq: num(rs.filter((r) => str(r, "date") === d.date)[0], "frequency"), i }));
    const win = (a: number, b: number) => {
      const s = days.slice(a, b);
      const t = { impressions: s.reduce((x, d) => x + d.impressions, 0), clicks: s.reduce((x, d) => x + d.clicks, 0), cost: s.reduce((x, d) => x + d.cost, 0) };
      return { ctr: div(t.clicks, t.impressions) ?? 0, cpm: (div(t.cost, t.impressions) ?? 0) * 1000, cost: t.cost };
    };
    const n = days.length;
    const now = win(n - 7, n);
    let peak = { ctr: 0, cpm: now.cpm };
    for (let i = 0; i + 7 <= Math.max(7, n - 7); i += 7) { const w = win(i, i + 7); if (w.ctr > peak.ctr) peak = w; }
    const ctrDrop = peak.ctr ? 1 - now.ctr / peak.ctr : 0;
    const cpmRise = peak.cpm ? now.cpm / peak.cpm - 1 : 0;
    const freq = mean(days.slice(-7).map((d) => d.freq));
    const freqTrend = slope(days.slice(-21).map((d) => d.freq));
    const status: Fatigue["status"] =
      n < 14 ? "Too new"
      : ctrDrop >= 0.3 && (freq >= 3 || cpmRise >= 0.25) ? "Rotate now"
      : ctrDrop >= 0.15 || (freq >= 2.5 && freqTrend > 0.02) ? "Rotate next week"
      : "Healthy";
    const weekly: (number | null)[] = [];
    for (let i = 0; i < 13; i++) {
      const end = n - (12 - i) * 7;
      weekly.push(end - 7 < 0 ? null : win(end - 7, end).ctr);
    }
    return { set, ad, days: n, status, ctrNow: now.ctr, ctrPeak: peak.ctr, ctrDrop, cpmRise, freq, spend7: now.cost, weekly };
  });
}

export function creativeFatigue(d: Data): SkillResult {
  const rows = fatigue(d.meta_ads ?? []);
  const now = rows.filter((r) => r.status === "Rotate now");
  const next = rows.filter((r) => r.status === "Rotate next week");
  const lastDates = byDate(d.meta_ads ?? []).map((x) => x.date);
  const weeks = Array.from({ length: 13 }, (_, i) => { const dt = lastDates[lastDates.length - 1 - (12 - i) * 7]; return dt ? short(dt) : ""; });
  const atRisk = [...now, ...next].reduce((a, r) => a + r.spend7, 0);
  const order = { "Rotate now": 0, "Rotate next week": 1, Healthy: 2, "Too new": 3 } as const;
  return {
    summary: now.length
      ? `${now.length} ads need new creative now and ${next.length} are close behind. Together they spend ${fmt(atRisk * 4.3, "usd")} a month on audiences that have stopped responding.`
      : next.length ? `No ad has burned out yet, but ${next.length} are starting to slip. Line up replacements this week.` : "All active ads are holding up.",
    kpis: [
      { label: "Rotate now", value: String(now.length), tone: now.length ? "bad" : "good" },
      { label: "Rotate next week", value: String(next.length) },
      { label: "Healthy", value: String(rows.filter((r) => r.status === "Healthy").length) },
      { label: "Spend at risk", value: `${fmt(atRisk * 4.3, "usd")}/mo` },
    ],
    findings: [...now, ...next].map((r) => ({
      severity: r.status === "Rotate now" ? "high" : "medium",
      title: `${r.status}: "${r.ad}" in ${r.set}`,
      detail: `Click rate down ${fmt(r.ctrDrop, "pct")} from its best week (${fmt(r.ctrPeak, "pct")} → ${fmt(r.ctrNow, "pct")}), cost per 1,000 views ${r.cpmRise >= 0 ? "up" : "down"} ${fmt(Math.abs(r.cpmRise), "pct")}, people see it ${r.freq.toFixed(1)} times a week. ${r.status === "Rotate now" ? "Swap in a new version with a different hook; keep the offer." : "Brief a replacement now so it's ready."}`,
      impact: `${fmt(r.spend7, "usd")} a week`,
    })),
    blocks: [
      { kind: "line", title: "Weekly click rate of the ads that are slipping", format: "pct", x: weeks, series: [...now, ...next].slice(0, 4).map((r) => ({ name: r.ad, values: r.weekly })) },
      { kind: "table", title: "Every active ad", columns: [
        { key: "ad", label: "Ad" }, { key: "set", label: "Ad set" }, { key: "status", label: "Status" }, { key: "days", label: "Days live", format: "num" },
        { key: "ctrDrop", label: "CTR vs best week", format: "pct" }, { key: "cpmRise", label: "CPM change", format: "pct" }, { key: "freq", label: "Frequency (7d)", format: "dec" }],
        rows: [...rows].sort((a, b) => order[a.status] - order[b.status]).map((r) => ({ ad: r.ad, set: r.set, status: r.status, days: r.days, ctrDrop: -r.ctrDrop, cpmRise: r.cpmRise, freq: r.freq })) },
      { kind: "text", title: "The rules", body: ["Rotate now: click rate is 30%+ below the ad's best week AND (frequency is 3+ or cost per 1,000 views is up 25%+).", "Rotate next week: click rate is 15%+ below its best, or frequency is 2.5+ and still climbing.", "Ads live less than 14 days are too new to judge."] },
    ],
  };
}

export function frequencyCaps(d: Data): SkillResult {
  const rows = d.meta_frequency ?? [];
  const order = ["1", "2", "3", "4", "5", "6-10", "11+"];
  const camps = [...groupBy(rows, (r) => str(r, "campaign")).entries()].map(([campaign, rs]) => {
    const b = [...rs].sort((x, y) => order.indexOf(str(x, "bucket")) - order.indexOf(str(y, "bucket")));
    const all = totals(rs);
    const avgCpa = cpa(all) ?? 0;
    const buckets = b.map((r) => ({ bucket: str(r, "bucket"), cost: num(r, "cost"), conv: num(r, "conversions"), reach: num(r, "reach"), cpa: div(num(r, "cost"), num(r, "conversions")), perK: (div(num(r, "conversions"), num(r, "impressions")) ?? 0) * 1000 }));
    // The cap is the last frequency where a purchase still costs under 1.75× what it costs at one view.
    const base = buckets[0]?.cpa ?? avgCpa;
    let capIdx = 0;
    for (let i = 1; i < buckets.length; i++) { const c = buckets[i].cpa; if (c === null || c > base * 1.75) break; capIdx = i; }
    const over = buckets.slice(capIdx + 1);
    const overCost = over.reduce((a, x) => a + x.cost, 0);
    const overConv = over.reduce((a, x) => a + x.conv, 0);
    const waste = Math.max(0, overCost - overConv * avgCpa);
    const capLabel = buckets[capIdx]?.bucket ?? "1";
    const capNum = capLabel === "6-10" ? 6 : capLabel === "11+" ? 11 : Number(capLabel);
    return { campaign, objective: str(rs[0], "objective"), avgCpa, buckets, capIdx, capNum, overCost, waste };
  });
  const waste = camps.reduce((a, c) => a + c.waste, 0);
  return {
    summary: `Past a certain number of views, extra impressions stop finding buyers. Capping each campaign where that happens frees about ${fmt(waste / 3, "usd")} a month to spend on new people.`,
    kpis: [
      { label: "Spend past the cap (90d)", value: fmt(camps.reduce((a, c) => a + c.overCost, 0), "usd") },
      { label: "Of which wasted", value: `${fmt(waste / 3, "usd")}/mo`, tone: "bad", hint: "Cost above your average CPA" },
      { label: "Campaigns reviewed", value: String(camps.length) },
    ],
    findings: camps.filter((c) => c.waste > 0).map((c) => ({
      severity: c.waste > 2000 ? "high" : "medium",
      title: `Cap ${c.campaign} at ${c.capNum} views per person per week`,
      detail: `Past ${c.capNum} views a week, a purchase costs ${fmt(c.buckets[c.capIdx + 1]?.cpa ?? null, "usd")} or more, against ${fmt(c.buckets[0]?.cpa ?? null, "usd")} at one view. ${/retarget/i.test(c.campaign) ? "For retargeting, shorten the audience window or exclude recent buyers if you can't set a cap directly." : "On Advantage+ / sales campaigns Meta doesn't offer a hard cap; use a Reach-objective test or tighter exclusions instead."}`,
      impact: `${fmt(c.waste / 3, "usd")} a month`,
    })),
    blocks: camps.map((c) => ({
      kind: "bar" as const, title: `${c.campaign}: cost per purchase at each frequency`, note: `Average ${fmt(c.avgCpa, "usd")}. Bars past the recommended cap are red.`, format: "usd" as const,
      items: c.buckets.map((b, i) => ({ label: `${b.bucket} view${b.bucket === "1" ? "" : "s"}`, value: b.cpa ?? 0, sub: `${fmt(b.reach, "num")} people · ${b.conv} purchases`, tone: (i > c.capIdx ? "bad" : "muted") as "bad" | "muted" })),
    })),
  };
}

export function audienceOverlap(d: Data): SkillResult {
  const pairs = d.meta_overlap ?? [];
  const sets = [...new Set(pairs.flatMap((p) => [str(p, "a"), str(p, "b")]))];
  const val = (a: string, b: string) => {
    const p = pairs.find((x) => (str(x, "a") === a && str(x, "b") === b) || (str(x, "a") === b && str(x, "b") === a));
    return a === b ? null : p ? num(p, "overlap_pct") / 100 : null;
  };
  const spend = new Map([...groupBy(d.meta_ads ?? [], (r) => str(r, "ad_set")).entries()].map(([k, rs]) => [k, totals(rs)]));
  const cpm = (s: string) => { const t = spend.get(s); return t ? (div(t.cost, t.impressions) ?? 0) * 1000 : 0; };
  const flagged = pairs.map((p) => {
    const a = str(p, "a"), b = str(p, "b"), o = num(p, "overlap_pct") / 100;
    const nested = num(p, "size_b") < num(p, "size_a") * 0.25 && o > 0.5;
    const both = (spend.get(a)?.cost ?? 0) + (spend.get(b)?.cost ?? 0);
    const inflated = both * o * 0.1; // assumption: self-competition raises CPM ~10% on the shared slice
    return { a, b, o, nested, inflated, sizeA: num(p, "size_a"), sizeB: num(p, "size_b") };
  }).filter((x) => x.o >= 0.2).sort((a, b) => b.inflated - a.inflated);
  return {
    summary: flagged.length
      ? `${flagged.length} pairs of ad sets share at least 20% of their audience, so you bid against yourself. Estimated extra cost: ${fmt(flagged.reduce((a, f) => a + f.inflated, 0) / 3, "usd")} a month.`
      : "No ad sets overlap by more than 20%.",
    kpis: [
      { label: "Overlapping pairs (20%+)", value: String(flagged.length), tone: flagged.length ? "bad" : "good" },
      { label: "Highest overlap", value: fmt(Math.max(0, ...pairs.map((p) => num(p, "overlap_pct") / 100)), "pct") },
      { label: "Est. extra cost", value: `${fmt(flagged.reduce((a, f) => a + f.inflated, 0) / 3, "usd")}/mo` },
    ],
    findings: flagged.map((f) => ({
      severity: f.o >= 0.4 ? "high" : "medium",
      title: f.nested ? `"${f.b}" sits inside "${f.a}"` : `"${f.a}" and "${f.b}" overlap ${fmt(f.o, "pct")}`,
      detail: f.nested
        ? `Exclude "${f.b}" from "${f.a}" so the smaller, warmer group only gets its own ads and bids. CPMs: ${fmt(cpm(f.a), "usd2")} vs ${fmt(cpm(f.b), "usd2")}.`
        : `Merge them into one ad set (Meta finds the buyers either way), or exclude one from the other. Keep the one with the better cost per purchase.`,
      impact: `~${fmt(f.inflated / 3, "usd")} a month`,
    })),
    blocks: [
      { kind: "heatmap", title: "How much each pair of ad sets overlaps", note: "Share of the row's audience also in the column's.", format: "pct", rows: sets, cols: sets, values: sets.map((a) => sets.map((b) => val(a, b))), scale: "high-bad", domain: [0, 0.4] },
      { kind: "text", title: "About the cost estimate", body: ["When two of your ad sets enter the same auction, you raise your own price. We assume a 10% CPM premium on the overlapping share of their combined spend. Meta doesn't report this directly, so treat it as an order of magnitude."] },
    ],
  };
}

export function metaAudit(d: Data): SkillResult {
  const rows = d.meta_ads ?? [];
  const all = totals(rows);
  const accRoas = roas(all) ?? 0;
  const sets = [...groupBy(rows, (r) => str(r, "ad_set")).entries()].map(([set, rs]) => {
    const last7 = rs.filter((r) => str(r, "date") >= (byDate(rs).at(-7)?.date ?? ""));
    return { set, campaign: str(rs[0], "campaign"), ...totals(rs), weeklyConv: totals(last7).conversions, ads: new Set(rs.map((r) => str(r, "ad"))).size, freq: mean(last7.map((r) => num(r, "frequency"))) };
  });
  const retarget = sets.filter((s) => /retarget/i.test(s.campaign)).reduce((a, s) => a + s.cost, 0) / (all.cost || 1);
  const fat = fatigue(rows);
  const overlaps = (d.meta_overlap ?? []).filter((p) => num(p, "overlap_pct") >= 20);
  const findings: Finding[] = [];
  const fNow = fat.filter((f) => f.status === "Rotate now");
  if (fNow.length) findings.push({ severity: "high", title: `${fNow.length} ads are worn out`, detail: `${fNow.map((f) => `"${f.ad}"`).join(", ")}: click rates down 30%+ with rising frequency. See Creative fatigue.` });
  const learning = sets.filter((s) => s.weeklyConv < 50);
  if (learning.length) findings.push({ severity: "medium", title: `${learning.length} of ${sets.length} ad sets are stuck in "learning limited"`, detail: `${learning.map((s) => `${s.set} (${s.weeklyConv} purchases last week)`).join("; ")}. Meta needs about 50 per ad set per week to optimise. Merge similar ad sets so fewer of them share the budget.` });
  for (const s of sets) {
    const r = roas(s) ?? 0;
    if (r > accRoas * 1.3 && s.freq < 2.5) findings.push({ severity: "low", title: `Room to scale ${s.set}`, detail: `ROAS ${fmt(r, "x")} vs ${fmt(accRoas, "x")} account, and frequency is only ${s.freq.toFixed(1)}. Raise budget 20% every 3–4 days and watch CPA.` });
  }
  if (overlaps.length) findings.push({ severity: "medium", title: `${overlaps.length} pairs of ad sets overlap 20%+`, detail: "You're bidding against yourself. See Audience overlap." });
  if (retarget > 0.25) findings.push({ severity: "medium", title: `Retargeting takes ${fmt(retarget, "pct")} of spend`, detail: "Above ~25%, retargeting mostly pays to reach people who'd buy anyway. Shift budget to prospecting and check it with a holdout test." });
  findings.push({ severity: "low", title: "Check tracking yourself: Conversions API and domain verification", detail: "Exports don't show whether your purchases are sent server-side (Conversions API) or your domain is verified. Since iOS 14.5, missing either undercounts sales by 15–30%. In Events Manager, check Event Match Quality is 6+ and the Purchase event is set up." });
  const order = { high: 0, medium: 1, low: 2 };
  findings.sort((a, b) => order[a.severity] - order[b.severity]);
  return {
    summary: `Meta returned ${fmt(accRoas, "x")} on ${fmt(all.cost, "usd")} over 90 days. ${findings.filter((f) => f.severity !== "low").length} issues to fix, led by: ${findings[0].title.toLowerCase()}.`,
    kpis: [
      { label: "Spend (90d)", value: fmt(all.cost, "usd") },
      { label: "ROAS", value: fmt(accRoas, "x") },
      { label: "Cost per purchase", value: fmt(cpa(all), "usd2") },
      { label: "Retargeting share", value: fmt(retarget, "pct"), tone: retarget > 0.25 ? "bad" : undefined },
    ],
    findings,
    blocks: [
      { kind: "bar", title: "Return on ad spend by ad set", format: "x", items: sets.sort((a, b) => (roas(b) ?? 0) - (roas(a) ?? 0)).map((s) => ({ label: s.set, value: roas(s) ?? 0, sub: `${fmt(s.cost, "usd")} · ${s.ads} ads`, tone: (roas(s) ?? 0) >= accRoas ? "good" : "bad" })) },
      { kind: "table", title: "Ad sets", columns: [
        { key: "set", label: "Ad set" }, { key: "cost", label: "Spend", format: "usd" }, { key: "cpa", label: "Cost / purchase", format: "usd2" },
        { key: "ctr", label: "CTR", format: "pct" }, { key: "freq", label: "Freq. (7d)", format: "dec" }, { key: "weeklyConv", label: "Purchases last week", format: "num" }],
        rows: sets.map((s) => ({ set: s.set, cost: s.cost, cpa: cpa(s), ctr: ctr(s), freq: s.freq, weeklyConv: s.weeklyConv })) },
    ],
  };
}
