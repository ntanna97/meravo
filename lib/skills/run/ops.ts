// Cross-platform operating skills: pacing, anomalies, device, day/hour, geo.
import type { Data } from "../registry.ts";
import type { Finding, Row, SkillResult } from "../types.ts";
import { byDate, cpa, cvr, div, fmt, groupBy, mean, median, num, roas, sd, short, str, totals } from "../util.ts";

/** Google + Meta daily rows in one shape, tagged with platform. */
export function dailyRows(d: Data): Row[] {
  return [
    ...(d.google_campaigns ?? []).map((r) => ({ ...r, platform: "Google Ads" })),
    ...(d.meta_ads ?? []).map((r) => ({ ...r, platform: "Meta Ads" })),
  ];
}

// ---- Pacing --------------------------------------------------------------------------------------
export function pacing(d: Data) {
  const budgets = d.budgets ?? [];
  const daily = dailyRows(d);
  const lastDate = daily.map((r) => str(r, "date")).sort().at(-1) ?? new Date().toISOString().slice(0, 10);
  const month = str(budgets[0] ?? {}, "month") || lastDate.slice(0, 7);
  const [y, m] = month.split("-").map(Number);
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const elapsed = lastDate.startsWith(month) ? Number(lastDate.slice(8, 10)) : 0;
  const remaining = daysInMonth - elapsed;
  return budgets.map((b) => {
    const rs = daily.filter((r) => str(r, "campaign") === str(b, "campaign") && str(r, "platform") === str(b, "platform"));
    const mtd = rs.filter((r) => str(r, "date").startsWith(month)).reduce((a, r) => a + num(r, "cost"), 0);
    const last7 = byDate(rs).slice(-7);
    const rate = mean(last7.map((x) => x.cost));
    const projected = mtd + rate * remaining;
    const budget = num(b, "budget");
    const pace = div(projected, budget) ?? 0;
    const needed = remaining > 0 ? Math.max(0, budget - mtd) / remaining : 0;
    return { platform: str(b, "platform"), campaign: str(b, "campaign"), budget, mtd, rate, projected, pace, needed, elapsed, remaining, daysInMonth };
  });
}
export function pacingMonitor(d: Data): SkillResult {
  const rows = pacing(d);
  const budget = rows.reduce((a, r) => a + r.budget, 0);
  const proj = rows.reduce((a, r) => a + r.projected, 0);
  const off = rows.filter((r) => r.pace > 1.05 || r.pace < 0.9).sort((a, b) => Math.abs(b.pace - 1) - Math.abs(a.pace - 1));
  const r0 = rows[0];
  return {
    summary: `At the last 7 days' pace you'll spend ${fmt(proj, "usd")} against ${fmt(budget, "usd")} budgeted this month (${fmt(div(proj, budget), "pct")}). ${off.length} campaigns need a daily budget change.`,
    kpis: [
      { label: "Projected month spend", value: fmt(proj, "usd"), hint: `Budget ${fmt(budget, "usd")}` },
      { label: "Pace", value: fmt(div(proj, budget), "pct"), tone: Math.abs((div(proj, budget) ?? 1) - 1) > 0.05 ? "bad" : "good" },
      { label: "Days left", value: String(r0?.remaining ?? 0), hint: `Day ${r0?.elapsed ?? 0} of ${r0?.daysInMonth ?? 30}` },
      { label: "Off-pace campaigns", value: String(off.length) },
    ],
    findings: off.map((r) => ({
      severity: Math.abs(r.pace - 1) > 0.15 ? "high" : "medium",
      title: `${r.campaign} will ${r.pace > 1 ? "overspend" : "underspend"} by ${fmt(Math.abs(r.projected - r.budget), "usd")}`,
      detail: `Spending ${fmt(r.rate, "usd")} a day; to land on ${fmt(r.budget, "usd")} set the daily budget to ${fmt(r.needed, "usd")} for the remaining ${r.remaining} days.`,
    })),
    blocks: [
      { kind: "bar", title: "Projected spend as a share of budget", note: "100% = exactly on budget.", format: "pct", items: rows.map((r) => ({ label: r.campaign, value: r.pace, sub: `${r.platform} · ${fmt(r.projected, "usd")} of ${fmt(r.budget, "usd")}`, tone: r.pace > 1.05 || r.pace < 0.9 ? "bad" : "good" })) },
      { kind: "table", title: "Daily budget changes to hit the month", columns: [
        { key: "campaign", label: "Campaign" }, { key: "mtd", label: "Spent so far", format: "usd" }, { key: "rate", label: "Now / day", format: "usd" },
        { key: "needed", label: "Set to / day", format: "usd" }, { key: "budget", label: "Month budget", format: "usd" }],
        rows: rows.map((r) => ({ campaign: `${r.campaign} (${r.platform})`, mtd: r.mtd, rate: r.rate, needed: r.needed, budget: r.budget })) },
    ],
  };
}

// ---- Anomalies -------------------------------------------------------------------------------------
const METRICS: { key: string; label: string; f: (t: ReturnType<typeof totals>) => number | null; fmt: "usd2" | "pct" | "usd" | "num"; why: (up: boolean) => string }[] = [
  { key: "cpc", label: "Cost per click", f: (t) => div(t.cost, t.clicks), fmt: "usd2", why: (up) => up ? "Usually a new competitor bidding, a bid strategy change, or lost Quality Score. Check Auction insights." : "Cheaper clicks: check traffic quality didn't drop." },
  { key: "cvr", label: "Conversion rate", f: (t) => cvr(t), fmt: "pct", why: (up) => up ? "Check for duplicate conversion tags before celebrating." : "A sudden drop with steady clicks usually means broken tracking, a site or checkout problem, or a stock-out. Check your tags first." },
  { key: "cost", label: "Spend", f: (t) => t.cost, fmt: "usd", why: (up) => up ? "A budget or bid change, or a broad match finding new traffic." : "Ads may be disapproved, out of budget, or a payment failed." },
  { key: "impressions", label: "Impressions", f: (t) => t.impressions, fmt: "num", why: (up) => up ? "Wider targeting or a new placement." : "Check for disapprovals, a paused ad group or a lost auction." },
];
export function anomalies(d: Data) {
  const daily = dailyRows(d);
  const out: { campaign: string; platform: string; metric: string; label: string; date: string; value: number; base: number; change: number; z: number; why: string; fmt: "usd2" | "pct" | "usd" | "num"; series: (number | null)[]; dates: string[] }[] = [];
  for (const [k, rs] of groupBy(daily, (r) => `${str(r, "platform")}\u0001${str(r, "campaign")}`)) {
    const [platform, campaign] = k.split("\u0001");
    const days = byDate(rs);
    if (days.length < 21) continue;
    for (const m of METRICS) {
      const vals = days.map((x) => m.f(x));
      const base = vals.slice(-35, -7).filter((v): v is number => v !== null);
      const mu = median(base);
      const s = sd(base) || mu * 0.1 || 1;
      for (let i = days.length - 7; i < days.length; i++) {
        const v = vals[i];
        if (v === null) continue;
        const z = (v - mu) / s;
        const change = mu ? v / mu - 1 : 0;
        if (Math.abs(z) >= 3 && Math.abs(change) >= 0.25) {
          const prev = out.find((o) => o.campaign === campaign && o.metric === m.key);
          if (prev && Math.abs(prev.z) >= Math.abs(z)) continue;
          if (prev) out.splice(out.indexOf(prev), 1);
          out.push({ campaign, platform, metric: m.key, label: m.label, date: days[i].date, value: v, base: mu, change, z, why: m.why(change > 0), fmt: m.fmt, series: vals.slice(-30), dates: days.slice(-30).map((x) => x.date) });
        }
      }
    }
  }
  return out.sort((a, b) => Math.abs(b.z) - Math.abs(a.z));
}
export function anomalyDetection(d: Data): SkillResult {
  const list = anomalies(d);
  // Spend moving either way without a plan is a problem; for the others only one direction is.
  const bad = (a: (typeof list)[number]) => a.metric === "cost" || (a.metric === "cpc" && a.change > 0) || ((a.metric === "cvr" || a.metric === "impressions") && a.change < 0);
  return {
    summary: list.length ? `${list.length} unusual changes in the last 7 days. The biggest: ${list[0].label.toLowerCase()} on ${list[0].campaign} ${list[0].change > 0 ? "up" : "down"} ${fmt(Math.abs(list[0].change), "pct")} on ${short(list[0].date)}.` : "Nothing unusual in the last 7 days.",
    kpis: [
      { label: "Anomalies (7 days)", value: String(list.length), tone: list.length ? "bad" : "good" },
      { label: "Bad direction", value: String(list.filter(bad).length) },
      { label: "Campaigns checked", value: String(new Set(dailyRows(d).map((r) => str(r, "campaign"))).size) },
    ],
    findings: list.map((a): Finding => ({
      severity: bad(a) && (Math.abs(a.z) >= 5 || (a.metric !== "cost" && Math.abs(a.change) >= 0.5)) ? "high" : bad(a) ? "medium" : "low",
      title: `${a.label} ${a.change > 0 ? "up" : "down"} ${fmt(Math.abs(a.change), "pct")}: ${a.campaign} (${a.platform})`,
      detail: `${short(a.date)}: ${fmt(a.value, a.fmt)} vs a usual ${fmt(a.base, a.fmt)}. ${a.why}`,
    })).sort((x, y) => ["high", "medium", "low"].indexOf(x.severity) - ["high", "medium", "low"].indexOf(y.severity)),
    blocks: list.slice(0, 3).map((a) => ({
      kind: "line" as const, title: `${a.label}: ${a.campaign}, last 30 days`, format: a.fmt, x: a.dates.map(short),
      series: [{ name: a.label, values: a.series }, { name: "Usual level", values: a.series.map(() => a.base) }],
      marks: [{ index: a.dates.indexOf(a.date), label: "Flagged" }],
    })),
  };
}

// ---- Device ---------------------------------------------------------------------------------------
export function deviceSplit(d: Data): SkillResult {
  const rows = d.by_device ?? [];
  const findings: Finding[] = [];
  const blocks: SkillResult["blocks"] = [];
  const adjust: Row[] = [];
  for (const [platform, rs] of groupBy(rows, (r) => str(r, "platform"))) {
    const all = totals(rs);
    const avg = roas(all) ?? 0;
    const devs = [...groupBy(rs, (r) => str(r, "device")).entries()].map(([device, x]) => ({ device, ...totals(x) }));
    blocks.push({ kind: "bar", title: `${platform}: return on ad spend by device`, note: `Average ${fmt(avg, "x")}`, format: "x", items: devs.map((x) => ({ label: x.device, value: roas(x) ?? 0, sub: `${fmt(x.cost, "usd")} · CVR ${fmt(cvr(x), "pct")}`, tone: (roas(x) ?? 0) >= avg ? "good" : "bad" })) });
    for (const [campaign, cr] of groupBy(rs, (r) => str(r, "campaign"))) {
      const ct = totals(cr);
      const cRoas = roas(ct) ?? 0;
      for (const x of cr) {
        const t = totals([x]);
        const r = roas(t) ?? 0;
        const ratio = cRoas ? r / cRoas : 1;
        const mod = Math.max(-0.9, Math.min(0.5, ratio - 1));
        if (platform === "Google Ads" && t.cost > 500 && Math.abs(mod) >= 0.2) adjust.push({ Campaign: campaign, Device: str(x, "device"), "Bid adj.": `${mod > 0 ? "+" : ""}${Math.round(mod * 100)}%` });
        if (t.cost > 1000 && ratio < 0.7) {
          findings.push({
            severity: t.cost > 5000 ? "high" : "medium",
            title: `${str(x, "device")} underperforms in ${campaign}`,
            detail: `${fmt(r, "x")} ROAS vs ${fmt(cRoas, "x")} for the campaign. ${platform === "Google Ads" ? `Set a ${Math.round(mod * 100)}% ${str(x, "device").toLowerCase()} bid adjustment${str(x, "device") === "Mobile" ? ", and check the landing page on a phone: a mobile gap this large is usually the page, not the audience" : ""}.` : "Meta has no device bids: check the ad's mobile format and the landing page on a phone."}`,
            impact: `${fmt((t.cost - t.conversions * (cpa(ct) ?? 0)) / 3, "usd")} a month`,
          });
        }
      }
    }
  }
  return {
    summary: findings.length ? `${findings.length} campaign-device combinations convert far below their campaign. Fixing them is worth about ${fmt(findings.reduce((a, f) => a + Number((f.impact ?? "0").replace(/[^0-9.]/g, "")), 0), "usd")} a month.` : "Devices perform in line with each other.",
    kpis: [
      { label: "Weak device splits", value: String(findings.length), tone: findings.length ? "bad" : "good" },
      { label: "Google bid adjustments", value: String(adjust.length) },
    ],
    findings,
    blocks: [...blocks, { kind: "table", title: "Suggested Google device bid adjustments", columns: [{ key: "Campaign", label: "Campaign" }, { key: "Device", label: "Device" }, { key: "Bid adj.", label: "Bid adjustment" }], rows: adjust }],
    downloads: [{ name: "Device bid adjustments", filename: "device-bid-adjustments.csv", rows: adjust as Record<string, string | number>[] }],
  };
}

// ---- Day and hour -----------------------------------------------------------------------------------
const DOWS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
export function dayHour(d: Data): SkillResult {
  const rows = d.by_hour ?? [];
  const all = totals(rows);
  const avgCpa = cpa(all) ?? 0;
  const cell = (dw: string, h: number) => totals(rows.filter((r) => str(r, "dow") === dw && num(r, "hour") === h));
  const values = DOWS.map((dw) => Array.from({ length: 24 }, (_, h) => roas(cell(dw, h))));
  const byHour = Array.from({ length: 24 }, (_, h) => ({ h, ...totals(rows.filter((r) => num(r, "hour") === h)) }));
  const dead = byHour.filter((x) => (cpa(x) ?? Infinity) > avgCpa * 2 && x.cost > 0);
  const cut = dead.reduce((a, x) => a + x.cost, 0);
  const lostConv = dead.reduce((a, x) => a + x.conversions, 0);
  const lostRev = dead.reduce((a, x) => a + x.revenue, 0);
  const best = [...byHour].sort((a, b) => (roas(b) ?? 0) - (roas(a) ?? 0)).slice(0, 4);
  const hrs = (xs: number[]) => xs.map((h) => `${h}:00`).join(", ");
  return {
    summary: dead.length ? `Ads running ${hrs(dead.map((x) => x.h))} cost more than twice your average per sale. Pausing those hours saves ${fmt(cut / 3, "usd")} a month and gives up about ${Math.round(lostConv / 3)} sales (${fmt(lostRev / 3, "usd")}).` : "No hour of the day is a clear money-loser.",
    kpis: [
      { label: "Hours to pause", value: String(dead.length) },
      { label: "Savings", value: `${fmt(cut / 3, "usd")}/mo`, tone: "good" },
      { label: "You'd give up", value: `${Math.round(lostConv / 3)} sales/mo`, hint: fmt(lostRev / 3, "usd") },
      { label: "Best hours", value: hrs(best.map((b) => b.h)) },
    ],
    findings: [
      ...(dead.length ? [{ severity: "medium" as const, title: `Pause or bid down ${hrs(dead.map((x) => x.h))}`, detail: `Cost per sale in these hours is ${fmt(div(cut, lostConv), "usd")} vs ${fmt(avgCpa, "usd")} overall. In Google, set an ad schedule with −90% for these hours rather than switching off, so brand searches still show. Meta only allows schedules on lifetime budgets.`, impact: `${fmt(cut / 3, "usd")} a month` }] : []),
      { severity: "low", title: `Lean into ${hrs(best.map((b) => b.h))}`, detail: `Highest return hours. A +15–20% Google bid adjustment here is a low-risk test.` },
    ],
    blocks: [
      { kind: "heatmap", title: "Return on ad spend by day and hour", note: "Darker green = more sales per dollar. Hours in your account's time zone.", format: "x", rows: DOWS, cols: Array.from({ length: 24 }, (_, h) => String(h)), values, scale: "high-good" },
      { kind: "bar", title: "Cost per sale by hour", format: "usd", items: byHour.map((x) => ({ label: `${x.h}:00`, value: cpa(x) ?? 0, tone: (cpa(x) ?? 0) > avgCpa * 2 ? "bad" : "muted" })) },
    ],
  };
}

// ---- Geo --------------------------------------------------------------------------------------------
export function geoAnalysis(d: Data): SkillResult {
  const rows = d.by_geo ?? [];
  const all = totals(rows);
  const avg = roas(all) ?? 0;
  const regions = [...groupBy(rows, (r) => str(r, "region")).entries()].map(([region, rs]) => ({ region, ...totals(rs) })).sort((a, b) => b.cost - a.cost);
  const share = (x: { cost: number }) => x.cost / (all.cost || 1);
  const weak = regions.filter((x) => share(x) >= 0.03 && (roas(x) ?? 0) < avg * 0.7);
  const strong = regions.filter((x) => share(x) >= 0.03 && (roas(x) ?? 0) > avg * 1.2);
  const tiny = regions.filter((x) => share(x) < 0.03 && (roas(x) ?? 0) < avg * 0.5);
  const lost = weak.reduce((a, x) => a + (x.cost - x.revenue / avg), 0);
  const adj = (x: (typeof regions)[number]) => Math.max(-0.6, Math.min(0.3, (roas(x) ?? 0) / avg - 1));
  return {
    summary: weak.length ? `${weak.map((w) => w.region).join(" and ")} take ${fmt(weak.reduce((a, w) => a + share(w), 0), "pct")} of spend but return well below average. Moving that budget to ${strong.map((s) => s.region).join(" and ") || "your best regions"} is worth about ${fmt(lost / 3, "usd")} a month in better-spent money.` : "No region is clearly dragging results down.",
    kpis: [
      { label: "Average ROAS", value: fmt(avg, "x") },
      { label: "Regions to cut back", value: String(weak.length + tiny.length), tone: weak.length ? "bad" : "good" },
      { label: "Regions to push", value: String(strong.length) },
    ],
    findings: [
      ...weak.map((w) => ({ severity: "high" as const, title: `${w.region} is quietly eating budget`, detail: `${fmt(share(w), "pct")} of spend at ${fmt(roas(w), "x")} ROAS. Set a ${Math.round(adj(w) * 100)}% location bid adjustment in Google, and test excluding it from Meta prospecting for 3 weeks.`, impact: `${fmt((w.cost - w.revenue / avg) / 3, "usd")} a month` })),
      ...strong.map((s) => ({ severity: "low" as const, title: `${s.region} deserves more`, detail: `${fmt(roas(s), "x")} ROAS. Add +${Math.round(adj(s) * 100)}% or give it its own campaign so it gets its own budget.` })),
      ...tiny.map((t) => ({ severity: "low" as const, title: `Exclude ${t.region}`, detail: `Small spend (${fmt(t.cost, "usd")}) at ${fmt(roas(t), "x")}. Not worth a split; just exclude it.` })),
    ],
    blocks: [
      { kind: "bar", title: "Return on ad spend by region", note: `Average ${fmt(avg, "x")}`, format: "x", items: regions.map((x) => ({ label: x.region, value: roas(x) ?? 0, sub: `${fmt(share(x), "pct")} of spend`, tone: (roas(x) ?? 0) < avg * 0.7 ? "bad" : (roas(x) ?? 0) > avg * 1.2 ? "good" : "muted" })) },
    ],
    downloads: [{ name: "Location bid adjustments", filename: "location-bid-adjustments.csv", rows: regions.filter((x) => Math.abs(adj(x)) >= 0.15).map((x) => ({ Location: x.region, "Bid adj.": `${adj(x) > 0 ? "+" : ""}${Math.round(adj(x) * 100)}%` })) }],
  };
}
