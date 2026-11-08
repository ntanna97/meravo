// Budget & measurement skills: channel mix, spend allocator, budget scenarios, ROAS forecast.
// Response curves are fitted per channel as revenue = β·spend^e on the last 90 days of daily data
// (log-log least squares). e < 1 means diminishing returns; marginal ROAS = e × average ROAS.
import type { Data } from "../registry.ts";
import type { Finding, Row, SkillResult } from "../types.ts";
import { div, fmt, groupBy, mean, num, sd, short, slope, str } from "../util.ts";

const MONTH = 30.4;
export const BREAK_EVEN_ROAS = 1.35; // ≈ 1 / 74% gross margin, typical for beauty DTC; assumption shown on screen

export type Curve = {
  channel: string; days: number; spend: number; revenue: number; conversions: number; roas: number;
  e: number; logBeta: number; smear: number; aov: number; firstDate: string; r2: number;
};

export function lastDays(rows: Row[], n: number) {
  const dates = [...new Set(rows.map((r) => str(r, "date")))].sort();
  const cut = dates[Math.max(0, dates.length - n)] ?? "";
  return rows.filter((r) => str(r, "date") >= cut);
}

export function fitCurves(d: Data, window = 90): Curve[] {
  const all = d.channel_daily ?? [];
  const rows = lastDays(all, window);
  return [...groupBy(rows, (r) => str(r, "channel")).entries()].map(([channel, rs]) => {
    const pts = rs.filter((r) => num(r, "spend") > 0 && num(r, "revenue") > 0).map((r) => [Math.log(num(r, "spend")), Math.log(num(r, "revenue"))]);
    const mx = mean(pts.map((p) => p[0])), my = mean(pts.map((p) => p[1]));
    let sxy = 0, sxx = 0, syy = 0;
    for (const [x, y] of pts) { sxy += (x - mx) * (y - my); sxx += (x - mx) ** 2; syy += (y - my) ** 2; }
    const e = Math.max(0.05, Math.min(1.1, sxx > 0 ? sxy / sxx : 0.7));
    const logBeta = my - e * mx;
    const resid = pts.map(([x, y]) => y - (logBeta + e * x));
    const smear = mean(resid.map((u) => Math.exp(u))) || 1;
    const spend = rs.reduce((a, r) => a + num(r, "spend"), 0);
    const revenue = rs.reduce((a, r) => a + num(r, "revenue"), 0);
    const conversions = rs.reduce((a, r) => a + num(r, "conversions"), 0);
    const firstDate = all.filter((r) => str(r, "channel") === channel && num(r, "spend") > 0).map((r) => str(r, "date")).sort()[0] ?? "";
    const r2 = syy > 0 ? 1 - resid.reduce((a, u) => a + u * u, 0) / syy : 0;
    return { channel, days: rs.length, spend, revenue, conversions, roas: div(revenue, spend) ?? 0, e, logBeta, smear, aov: div(revenue, conversions) ?? 50, firstDate, r2 };
  }).filter((c) => c.spend > 0).sort((a, b) => b.spend - a.spend);
}

/** Expected daily revenue at a daily spend. */
export const revAt = (c: Curve, x: number) => (x <= 0 ? 0 : Math.exp(c.logBeta) * Math.pow(x, c.e) * c.smear);
export const marginalAt = (c: Curve, x: number) => (x <= 0 ? 0 : (c.e * revAt(c, x)) / x);
export const daily = (c: Curve) => c.spend / Math.max(1, c.days);

/** Split a daily budget to equalise marginal ROAS, keeping each channel between half and double today's spend. */
export function optimise(curves: Curve[], budget: number, fixed: string[] = []) {
  const lo = curves.map((c) => (fixed.includes(c.channel) ? daily(c) : daily(c) * 0.5)), hi = curves.map((c) => (fixed.includes(c.channel) ? daily(c) : daily(c) * 2));
  const at = (lambda: number) => curves.map((c, i) => {
    // marginal(x) = e·β·smear·x^(e-1) = λ  →  x = (e·β·smear/λ)^(1/(1-e))
    const x = c.e >= 0.999 ? (marginalAt(c, hi[i]) > lambda ? hi[i] : lo[i]) : Math.pow((c.e * Math.exp(c.logBeta) * c.smear) / lambda, 1 / (1 - c.e));
    return Math.max(lo[i], Math.min(hi[i], x));
  });
  let a = 1e-6, b = 1e3;
  for (let k = 0; k < 200; k++) {
    const m = Math.sqrt(a * b);
    const total = at(m).reduce((s, x) => s + x, 0);
    if (total > budget) a = m; else b = m;
  }
  return at(Math.sqrt(a * b));
}

const pctChange = (a: number, b: number) => (b ? a / b - 1 : 0);

export function channelMix(d: Data): SkillResult {
  const curves = fitCurves(d);
  if (!curves.length) return empty("No channel data yet.");
  const now = curves.map(daily);
  const budget = now.reduce((a, x) => a + x, 0);
  const lastDate = (d.channel_daily ?? []).map((r) => str(r, "date")).sort().at(-1) ?? "";
  const testing = curves.filter((c) => (Date.parse(lastDate) - Date.parse(c.firstDate)) / 86_400_000 < 90).map((c) => c.channel);
  const best = optimise(curves, budget, testing);
  const revNow = curves.reduce((a, c, i) => a + revAt(c, now[i]), 0);
  const revBest = curves.reduce((a, c, i) => a + revAt(c, best[i]), 0);
  const convNow = curves.reduce((a, c, i) => a + revAt(c, now[i]) / c.aov, 0);
  const convBest = curves.reduce((a, c, i) => a + revAt(c, best[i]) / c.aov, 0);
  const sens = [0.8, 1, 1.2].map((m) => ({ m, x: optimise(curves, budget * m, testing) }));
  const curveBlocks = curves.slice(0, 6).map((c, i) => {
    const xs = Array.from({ length: 13 }, (_, k) => now[i] * (0.25 + k * 0.25));
    return {
      kind: "line" as const, title: `${c.channel}: return on each extra dollar as spend grows`, format: "x" as const,
      note: `Today ${fmt(now[i] * MONTH, "usd")}/mo. Below the dashed line (${BREAK_EVEN_ROAS}×) an extra dollar loses money after product costs.`,
      x: xs.map((x) => fmt(x * MONTH, "usd")),
      series: [{ name: "Marginal ROAS", values: xs.map((x) => marginalAt(c, x)) }, { name: "Break-even", values: xs.map(() => BREAK_EVEN_ROAS) }],
      marks: [{ index: 3, label: "Today" }],
    };
  });
  return {
    summary: `Moving the same ${fmt(budget * MONTH, "usd")} a month toward the channels with the best return on their last dollar adds about ${fmt((revBest - revNow) * MONTH, "usd")} in platform-reported revenue (${fmt(pctChange(revBest, revNow), "pct")}) and ${Math.round((convBest - convNow) * MONTH)} more conversions a month.`,
    kpis: [
      { label: "Monthly budget", value: fmt(budget * MONTH, "usd") },
      { label: "Revenue now", value: `${fmt(revNow * MONTH, "usd")}/mo`, hint: "Platform-reported, last 90 days" },
      { label: "With the new split", value: `${fmt(revBest * MONTH, "usd")}/mo`, tone: "good", hint: `${fmt(pctChange(revBest, revNow), "pct")} more` },
      { label: "Extra conversions", value: `+${Math.round((convBest - convNow) * MONTH)}/mo` },
    ],
    findings: curves.map((c, i) => ({ c, i, delta: best[i] - now[i] })).filter((x) => Math.abs(x.delta) / now[x.i] >= 0.1).sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta)).map(({ c, i, delta }) => ({
      severity: Math.abs(delta) / now[i] > 0.4 ? "high" : "medium",
      title: `${delta > 0 ? "Increase" : "Cut"} ${c.channel} to ${fmt(best[i] * MONTH, "usd")}/mo (${delta > 0 ? "+" : ""}${fmt(delta / now[i], "pct")})`,
      detail: `Its last dollar returns ${fmt(marginalAt(c, now[i]), "x")} today vs ${fmt(c.roas, "x")} on average${delta < 0 ? (marginalAt(c, now[i]) < BREAK_EVEN_ROAS ? `: below the ${BREAK_EVEN_ROAS}× break-even, so the audience is close to saturated` : ": other channels return more on each extra dollar") : ": it still has headroom"}. At the new level its last dollar returns ${fmt(marginalAt(c, best[i]), "x")}. Move in 20% steps.`,
    })),
      ...testing.map((t) => ({ severity: "low" as const, title: `${t} held at today's budget`, detail: "Under 90 days of history: too new to trust its curve. It stays as a test until then." })),
    blocks: [
      { kind: "table", title: "Current vs recommended split (monthly)", columns: [
        { key: "channel", label: "Channel" }, { key: "now", label: "Now", format: "usd" }, { key: "best", label: "Recommended", format: "usd" },
        { key: "roas", label: "Avg ROAS", format: "x" }, { key: "mNow", label: "Last-dollar ROAS now", format: "x" }, { key: "mBest", label: "…after", format: "x" }],
        rows: curves.map((c, i) => ({ channel: c.channel, now: now[i] * MONTH, best: best[i] * MONTH, roas: c.roas, mNow: marginalAt(c, now[i]), mBest: marginalAt(c, best[i]) })) },
      { kind: "table", title: "If the total budget changes by 20%", columns: [{ key: "channel", label: "Channel" }, ...sens.map((s) => ({ key: `b${s.m}`, label: `${fmt(budget * s.m * MONTH, "usd")} total`, format: "usd" as const }))],
        rows: curves.map((c, i) => ({ channel: c.channel, ...Object.fromEntries(sens.map((s) => [`b${s.m}`, s.x[i] * MONTH])) })) },
      ...curveBlocks,
      { kind: "text", title: "How this is worked out", body: [
        "For each channel we fit how revenue grows with daily spend over the last 90 days (a curve that flattens as you spend more). The split shown gives every channel the same return on its last dollar, which is where total revenue is highest.",
        "It uses the revenue each platform reports, which over-credits ads. Meravo's full model (with experiments) corrects for that; until then, move in 20% steps and watch total store sales.",
        "Each channel is kept between half and double today's spend, because the curves are only reliable near spend levels you've actually run.",
      ] },
    ],
  };
}

function tierOf(c: Curve, blended: number, lastDate: string) {
  const age = (Date.parse(lastDate) - Date.parse(c.firstDate)) / 86_400_000;
  const m = marginalAt(c, daily(c));
  if (age < 90) return { tier: "Testing" as const, status: "Testing" };
  // Marginal ROAS is always below average ROAS when returns diminish, so judge the last dollar against break-even.
  void blended;
  if (m < BREAK_EVEN_ROAS) return { tier: "Proven" as const, status: "Saturated" };
  if (m >= BREAK_EVEN_ROAS * 1.25) return { tier: "Scaling" as const, status: "Scaling" };
  return { tier: "Proven" as const, status: "Steady" };
}

export function spendAllocator(d: Data): SkillResult {
  const curves = fitCurves(d, 90);
  if (!curves.length) return empty("No channel data yet.");
  const store = lastDays(d.store_daily ?? [], 90);
  const spend = curves.reduce((a, c) => a + c.spend, 0);
  const storeRev = store.reduce((a, r) => a + num(r, "revenue"), 0);
  const newRev = store.reduce((a, r) => a + num(r, "new_customer_revenue"), 0);
  const mer = div(storeRev, spend);
  const amer = newRev ? div(newRev, spend) : null;
  const blended = div(curves.reduce((a, c) => a + c.revenue, 0), spend) ?? 0;
  const lastDate = (d.channel_daily ?? []).map((r) => str(r, "date")).sort().at(-1) ?? "";
  const rows = curves.map((c) => ({ c, ...tierOf(c, blended, lastDate), m: marginalAt(c, daily(c)) }));
  // Moves: 15% of each saturated channel, to the scaling channels in proportion to their last-dollar return
  const from = rows.filter((x) => x.status === "Saturated");
  const to = rows.filter((x) => x.status === "Scaling");
  const moves: { from: string; to: string; amount: number; why: string }[] = [];
  for (const f of from) {
    const pool = daily(f.c) * 0.15 * MONTH;
    const w = to.reduce((a, t) => a + t.m, 0);
    for (const t of to) moves.push({ from: f.c.channel, to: t.c.channel, amount: (pool * t.m) / (w || 1), why: `Last dollar returns ${fmt(f.m, "x")} in ${f.c.channel} vs ${fmt(t.m, "x")} in ${t.c.channel}` });
  }
  const gain = moves.reduce((a, mv) => {
    const cf = curves.find((c) => c.channel === mv.from)!, ct = curves.find((c) => c.channel === mv.to)!;
    const dx = mv.amount / MONTH;
    return a + (revAt(ct, daily(ct) + dx) - revAt(ct, daily(ct))) - (revAt(cf, daily(cf)) - revAt(cf, daily(cf) - dx));
  }, 0) * MONTH;
  const share = (tier: string) => rows.filter((x) => x.tier === tier).reduce((a, x) => a + x.c.spend, 0) / spend;
  const after = (tier: string) => {
    const moved = (ch: string) => moves.reduce((a, m) => a + (m.to === ch ? m.amount : 0) - (m.from === ch ? m.amount : 0), 0) / MONTH * curves[0].days;
    return rows.filter((x) => x.tier === tier).reduce((a, x) => a + x.c.spend + moved(x.c.channel), 0) / spend;
  };
  const target = { Proven: 0.7, Scaling: 0.2, Testing: 0.1 } as const;
  const merLift = div(gain * 0.72, storeRev / 90 * MONTH) ?? 0;
  return {
    summary: `Marketing efficiency (MER) is ${fmt(mer, "x")}: ${fmt(storeRev / 90 * MONTH, "usd")} of store sales a month on ${fmt(spend / 90 * MONTH, "usd")} of ads. ${from.length ? `${from.map((x) => x.c.channel).join(" and ")} ${from.length > 1 ? "are" : "is"} saturated; moving 15% of ${from.length > 1 ? "their" : "its"} budget to ${to.map((x) => x.c.channel).join(" and ")} should lift MER about ${fmt(merLift, "pct")}.` : "No channel is clearly saturated."}`,
    kpis: [
      { label: "MER", value: fmt(mer, "x"), hint: "Store sales ÷ ad spend" },
      { label: "Acquisition MER", value: amer === null ? "–" : fmt(amer, "x"), hint: "New-customer sales ÷ ad spend" },
      { label: "Blended platform ROAS", value: fmt(blended, "x") },
      { label: "Expected MER lift", value: `+${fmt(merLift, "pct")}`, tone: "good", hint: "Confidence: medium" },
    ],
    findings: [
      ...from.map((x) => ({ severity: "high" as const, title: `${x.c.channel} is saturated`, detail: `Average ROAS ${fmt(x.c.roas, "x")} looks fine, but the last dollar returns only ${fmt(x.m, "x")}, below the ${BREAK_EVEN_ROAS}× break-even. Extra spend here mostly reaches people who were buying anyway.` })),
      ...to.map((x) => ({ severity: "medium" as const, title: `${x.c.channel} has room to scale`, detail: `Last dollar returns ${fmt(x.m, "x")}, well above the ${BREAK_EVEN_ROAS}× break-even. Add budget in steps of 10–20% and recheck after 7–14 days.` })),
      ...rows.filter((x) => x.status === "Testing").map((x) => ({ severity: "low" as const, title: `${x.c.channel} is still a test`, detail: `Under 90 days of history. Keep it inside the 10% testing budget until its curve settles.` })),
    ],
    blocks: [
      { kind: "table", title: "Channel efficiency (last 90 days)", columns: [
        { key: "channel", label: "Channel" }, { key: "spend", label: "Spend/mo", format: "usd" }, { key: "rev", label: "Revenue/mo", format: "usd" },
        { key: "roas", label: "ROAS", format: "x" }, { key: "m", label: "Marginal ROAS", format: "x" }, { key: "status", label: "Status" }],
        rows: rows.map((x) => ({ channel: x.c.channel, spend: (x.c.spend / x.c.days) * MONTH, rev: (x.c.revenue / x.c.days) * MONTH, roas: x.c.roas, m: x.m, status: x.status })) },
      { kind: "table", title: "Recommended moves (do these, then wait 14 days)", columns: [{ key: "from", label: "From" }, { key: "to", label: "To" }, { key: "amount", label: "Amount/mo", format: "usd" }, { key: "why", label: "Why" }], rows: moves },
      { kind: "table", title: "70-20-10 split: proven / scaling / testing", columns: [{ key: "tier", label: "Tier" }, { key: "target", label: "Target", format: "pct" }, { key: "now", label: "Now", format: "pct" }, { key: "after", label: "After moves", format: "pct" }],
        rows: (["Proven", "Scaling", "Testing"] as const).map((t) => ({ tier: t, target: target[t], now: share(t), after: after(t) })) },
      { kind: "text", title: "Monitoring plan", body: ["Review in 14 days. Watch: total store sales (not just platform ROAS), CPA in the channels you added to, and frequency on Meta.", "Never move more than 20% of a channel's budget at once; the algorithms need time to re-learn."] },
    ],
  };
}

export function budgetScenarios(d: Data): SkillResult {
  const curves = fitCurves(d);
  if (!curves.length) return empty("No channel data yet.");
  const now = curves.map(daily);
  const steps = [-0.3, -0.2, -0.1, 0, 0.1, 0.2, 0.3, 0.5, 0.75, 1];
  const scen = steps.map((s) => {
    const x = optimise(curves, now.reduce((a, b) => a + b, 0) * (1 + s));
    const rev = curves.reduce((a, c, i) => a + revAt(c, x[i]), 0);
    const conv = curves.reduce((a, c, i) => a + revAt(c, x[i]) / c.aov, 0);
    const spend = x.reduce((a, b) => a + b, 0);
    const prev = s;
    return { s: prev, spend, rev, conv, roas: rev / spend, cpa: spend / conv };
  });
  const base = scen.find((x) => x.s === 0)!;
  const marg = scen.map((x, i) => (i === 0 ? null : (x.rev - scen[i - 1].rev) / (x.spend - scen[i - 1].spend)));
  const breakIdx = marg.findIndex((m) => m !== null && m < BREAK_EVEN_ROAS);
  const rec = breakIdx > 0 ? scen[breakIdx - 1] : scen[scen.length - 1];
  const room = curves.map((c, i) => {
    // spend where this channel's last dollar hits break-even
    let x = now[i];
    for (let k = 0; k < 60 && marginalAt(c, x) > BREAK_EVEN_ROAS; k++) x *= 1.05;
    return { channel: c.channel, now: now[i] * MONTH, max: x * MONTH, headroom: x / now[i] - 1, m: marginalAt(c, now[i]) };
  }).sort((a, b) => b.headroom - a.headroom);
  return {
    summary: `Scaling stays profitable up to about ${fmt(rec.spend * MONTH, "usd")} a month (${rec.s >= 0 ? "+" : ""}${fmt(rec.s, "pct")} vs today). Past that, each extra dollar returns less than the ${BREAK_EVEN_ROAS}× you need to break even. ${room[0].channel} has the most room; ${room[room.length - 1].channel} the least.`,
    kpis: [
      { label: "Today", value: `${fmt(base.spend * MONTH, "usd")}/mo`, hint: `CPA ${fmt(base.cpa, "usd2")} · ROAS ${fmt(base.roas, "x")}` },
      { label: "Recommended ceiling", value: `${fmt(rec.spend * MONTH, "usd")}/mo`, tone: "good", hint: `CPA ${fmt(rec.cpa, "usd2")} · ROAS ${fmt(rec.roas, "x")}` },
      { label: "Extra conversions there", value: `+${Math.round((rec.conv - base.conv) * MONTH)}/mo` },
    ],
    findings: [
      { severity: "medium", title: `Scale in two steps to ${fmt(rec.spend * MONTH, "usd")}`, detail: `Go halfway first, hold 14 days, check CPA against the projection (${fmt((base.cpa + rec.cpa) / 2, "usd2")} expected at the midpoint), then take the second step.` },
      ...room.filter((r) => r.headroom < 0.05).map((r) => ({ severity: "high" as const, title: `Don't add budget to ${r.channel}`, detail: `Its last dollar already returns ${fmt(r.m, "x")}, below break-even. New money there buys sales you'd likely get anyway.` })),
    ],
    blocks: [
      { kind: "line", title: "What happens at each budget", format: "usd2", x: scen.map((x) => fmt(x.spend * MONTH, "usd")), series: [{ name: "CPA", values: scen.map((x) => x.cpa) }], marks: [{ index: steps.indexOf(0), label: "Today" }, ...(breakIdx > 0 ? [{ index: breakIdx - 1, label: "Ceiling" }] : [])] },
      { kind: "table", title: "Budget scenarios (monthly, best split at each level)", columns: [
        { key: "change", label: "Change" }, { key: "spend", label: "Spend", format: "usd" }, { key: "conv", label: "Conversions", format: "num" },
        { key: "cpa", label: "CPA", format: "usd2" }, { key: "roas", label: "ROAS", format: "x" }, { key: "marg", label: "Return on the extra", format: "x" }],
        rows: scen.map((x, i) => ({ change: `${x.s >= 0 ? "+" : ""}${Math.round(x.s * 100)}%`, spend: x.spend * MONTH, conv: x.conv * MONTH, cpa: x.cpa, roas: x.roas, marg: marg[i] })) },
      { kind: "bar", title: "Room to scale before break-even, by channel", format: "pct", items: room.map((r) => ({ label: r.channel, value: Math.max(0, r.headroom), sub: `${fmt(r.now, "usd")} → ${fmt(r.max, "usd")}/mo`, tone: r.headroom < 0.05 ? "bad" : "good" })) },
      { kind: "text", title: "Assumptions", body: [`Break-even = ${BREAK_EVEN_ROAS}× return on the extra dollar (about a 74% gross margin, typical for beauty). Change it when you add your margin in Brand memory.`, "Curves come from the last 90 days. Impression share and auction effects show up through the flattening curve, not separately."] },
    ],
  };
}

export function roasForecast(d: Data): SkillResult {
  const rows = d.channel_daily ?? [];
  const days = [...groupBy(rows, (r) => str(r, "date")).entries()].sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([date, rs]) => ({ date, spend: rs.reduce((a, r) => a + num(r, "spend"), 0), revenue: rs.reduce((a, r) => a + num(r, "revenue"), 0) }));
  if (days.length < 56) return empty("Needs at least 8 weeks of daily channel data.");
  const last = days.at(-1)!.date;
  const window = (from: string, to: string) => days.filter((x) => x.date > from && x.date <= to);
  const shift = (dt: string, n: number) => new Date(Date.parse(dt) + n * 86_400_000).toISOString().slice(0, 10);
  const roasOf = (xs: typeof days) => div(xs.reduce((a, x) => a + x.revenue, 0), xs.reduce((a, x) => a + x.spend, 0));
  const trail = roasOf(window(shift(last, -28), last)) ?? 0;
  const weeks: number[] = [];
  for (let w = 12; w >= 1; w--) { const v = roasOf(window(shift(last, -7 * w), shift(last, -7 * (w - 1)))); if (v) weeks.push(v); }
  const trendPerWeek = slope(weeks) / (mean(weeks) || 1) * 0.5; // damped
  const noise = sd(weeks.map((w, i) => Math.log(w) - Math.log(weeks[Math.max(0, i - 1)] ?? w)));
  const hasYear = Date.parse(last) - Date.parse(days[0].date) >= 360 * 86_400_000;
  const horizons = [30, 60, 90].map((h) => {
    const lyBase = hasYear ? roasOf(window(shift(last, -365 - 28), shift(last, -365))) : null;
    const lyWin = hasYear ? roasOf(window(shift(last, -365 + h - 30), shift(last, -365 + h))) : null;
    const seasonIdx = lyBase && lyWin ? lyWin / lyBase : 1;
    const trend = 1 + trendPerWeek * (h / 7);
    const expected = trail * seasonIdx * trend;
    const spread = Math.max(0.06, (noise || 0.08) * Math.sqrt(h / 7) * 1.28);
    const spend = mean(window(shift(last, -28), last).map((x) => x.spend)) * 30;
    return { h, seasonIdx, trend, expected, low: expected * Math.exp(-spread), high: expected * Math.exp(spread), spend };
  });
  const hist = days.slice(-120);
  const weeklyHist: { label: string; v: number | null }[] = [];
  for (let i = hist.length - 1; i >= 6; i -= 7) weeklyHist.unshift({ label: short(hist[i].date), v: roasOf(hist.slice(i - 6, i + 1)) });
  const futureLabels = horizons.map((h) => `Days ${h.h - 29}–${h.h}`);
  const n = weeklyHist.length;
  return {
    summary: `Expect ROAS of about ${fmt(horizons[0].expected, "x")} over the next 30 days (likely ${fmt(horizons[0].low, "x")}–${fmt(horizons[0].high, "x")}), against ${fmt(trail, "x")} for the last 28. ${hasYear ? `Last year the same weeks ran ${fmt(horizons[0].seasonIdx - 1, "pct")} ${horizons[0].seasonIdx >= 1 ? "above" : "below"} the weeks before, and that's built in.` : "There's less than a year of history, so seasonality isn't included."}`,
    kpis: horizons.map((h) => ({ label: h.h === 30 ? "Next 30 days" : `Days ${h.h - 29}–${h.h}`, value: fmt(h.expected, "x"), hint: `Range ${fmt(h.low, "x")}–${fmt(h.high, "x")} · ${fmt(h.expected * h.spend, "usd")} revenue/mo` })),
    findings: [
      ...horizons.filter((h) => Math.abs(h.seasonIdx - 1) >= 0.1).map((h) => ({ severity: (h.seasonIdx < 1 ? "medium" : "low") as "medium" | "low", title: `${h.seasonIdx > 1 ? "Seasonal lift" : "Seasonal dip"} expected in the ${h.h}-day window`, detail: `Last year ROAS moved ${fmt(h.seasonIdx - 1, "pct")} over the same weeks. ${h.seasonIdx < 1 ? "Plan lower targets now rather than explaining a miss later." : "Lock creative and budget early; CPMs rise for everyone."}` })),
      { severity: "medium", title: "Risks toward the low end", detail: "Creative fatigue (see Creative fatigue), budget increases (each +20% usually trims ROAS 8–12%), and CPM inflation in peak weeks." },
    ],
    blocks: [
      { kind: "line", title: "Weekly ROAS and forecast", format: "x", x: [...weeklyHist.map((w) => w.label), ...futureLabels],
        series: [
          { name: "Actual", values: [...weeklyHist.map((w) => w.v), null, null, null] },
          { name: "Expected", values: [...Array(n - 1).fill(null), weeklyHist[n - 1].v, ...horizons.map((h) => h.expected)] },
          { name: "Best case", values: [...Array(n - 1).fill(null), weeklyHist[n - 1].v, ...horizons.map((h) => h.high)] },
          { name: "Conservative", values: [...Array(n - 1).fill(null), weeklyHist[n - 1].v, ...horizons.map((h) => h.low)] },
        ], marks: [{ index: n - 1, label: "Today" }] },
      { kind: "table", title: "Forecast and its assumptions", columns: [
        { key: "h", label: "Window" }, { key: "low", label: "Conservative", format: "x" }, { key: "exp", label: "Expected", format: "x" }, { key: "high", label: "Best case", format: "x" },
        { key: "season", label: "Seasonality", format: "pct" }, { key: "trend", label: "Trend", format: "pct" }, { key: "rev", label: "Revenue/mo at today's spend", format: "usd" }],
        rows: horizons.map((h) => ({ h: `Days ${h.h - 29}–${h.h}`, low: h.low, exp: h.expected, high: h.high, season: h.seasonIdx - 1, trend: h.trend - 1, rev: h.expected * h.spend })) },
      { kind: "text", title: "How it's built", body: ["Starts from the last 28 days' ROAS, adds the trend of the last 12 weeks (halved, because trends rarely hold), then applies how the same calendar weeks moved last year.", "The range widens with time and comes from how much your weekly ROAS normally moves around. Uses platform-reported revenue."] },
    ],
  };
}

export function empty(summary: string): SkillResult {
  return { summary, kpis: [{ label: "Status", value: "Needs data" }], findings: [], blocks: [{ kind: "text", title: "What's missing", body: [summary, "Upload the report on Your data, or switch it back to the sample."] }] };
}

export type { Finding };
