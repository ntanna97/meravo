// Journey & testing skills: attribution models, conversion paths, retargeting window, A/B tests.
import type { Data } from "../registry.ts";
import type { Finding, Row, SkillResult } from "../types.ts";
import { div, fmt, groupBy, num, str } from "../util.ts";
import { empty, fitCurves } from "./measure.ts";

const steps = (r: Row) => str(r, "path").split(/\s*>\s*/).map((s) => s.trim()).filter(Boolean);
export const MODELS = ["Last click", "First click", "Linear", "Time decay", "Position based", "Data-driven"] as const;
type Model = (typeof MODELS)[number];

function weights(n: number, model: Model): number[] {
  if (n === 1) return [1];
  switch (model) {
    case "Last click": return Array.from({ length: n }, (_, i) => (i === n - 1 ? 1 : 0));
    case "First click": return Array.from({ length: n }, (_, i) => (i === 0 ? 1 : 0));
    case "Linear": return Array(n).fill(1 / n);
    case "Time decay": { const w = Array.from({ length: n }, (_, i) => Math.pow(2, i - (n - 1))); const s = w.reduce((a, b) => a + b, 0); return w.map((x) => x / s); }
    case "Position based": return n === 2 ? [0.5, 0.5] : Array.from({ length: n }, (_, i) => (i === 0 || i === n - 1 ? 0.4 : 0.2 / (n - 2)));
    default: return Array(n).fill(1 / n);
  }
}

/** Shapley values over channel sets: the value of a set of channels = conversions of paths using only those channels. */
function shapley(paths: Row[], key: "conversions" | "revenue") {
  const chans = [...new Set(paths.flatMap(steps))];
  const idx = new Map(chans.map((c, i) => [c, i]));
  const pathMasks = paths.map((p) => ({ mask: steps(p).reduce((m, c) => m | (1 << idx.get(c)!), 0), v: num(p, key) }));
  const n = chans.length;
  const v = new Float64Array(1 << n);
  for (let S = 0; S < 1 << n; S++) for (const p of pathMasks) if ((p.mask & S) === p.mask) v[S] += p.v;
  const fact = (k: number) => { let f = 1; for (let i = 2; i <= k; i++) f *= i; return f; };
  const out = new Map<string, number>();
  chans.forEach((c, i) => {
    let phi = 0;
    for (let S = 0; S < 1 << n; S++) {
      if (S & (1 << i)) continue;
      let size = 0; for (let x = S; x; x &= x - 1) size++;
      phi += (fact(size) * fact(n - size - 1)) / fact(n) * (v[S | (1 << i)] - v[S]);
    }
    out.set(c, phi);
  });
  return out;
}

export function attribute(paths: Row[]) {
  const chans = [...new Set(paths.flatMap(steps))];
  const table = new Map<string, Record<Model, { conv: number; rev: number }>>();
  for (const c of chans) table.set(c, Object.fromEntries(MODELS.map((m) => [m, { conv: 0, rev: 0 }])) as Record<Model, { conv: number; rev: number }>);
  for (const p of paths) {
    const s = steps(p);
    for (const m of MODELS) {
      if (m === "Data-driven") continue;
      weights(s.length, m).forEach((w, i) => { const t = table.get(s[i])![m]; t.conv += w * num(p, "conversions"); t.rev += w * num(p, "revenue"); });
    }
  }
  if (chans.length <= 14) {
    const sc = shapley(paths, "conversions"), sr = shapley(paths, "revenue");
    for (const c of chans) table.get(c)!["Data-driven"] = { conv: sc.get(c) ?? 0, rev: sr.get(c) ?? 0 };
  }
  return { chans, table };
}

export function attributionComparison(d: Data): SkillResult {
  const paths = d.conversion_paths ?? [];
  if (!paths.length) return empty("No conversion paths yet.");
  const { chans, table } = attribute(paths);
  const spend = new Map(fitCurves(d).map((c) => [c.channel, c.spend]));
  const total = paths.reduce((a, p) => a + num(p, "conversions"), 0);
  const avgTouch = paths.reduce((a, p) => a + steps(p).length * num(p, "conversions"), 0) / total;
  const swing = chans.map((c) => {
    const vals = MODELS.map((m) => table.get(c)![m].conv);
    return { c, last: table.get(c)!["Last click"].conv, first: table.get(c)!["First click"].conv, dd: table.get(c)!["Data-driven"].conv, min: Math.min(...vals), max: Math.max(...vals) };
  }).sort((a, b) => (b.max - b.min) - (a.max - a.min));
  const multiShare = paths.filter((p) => steps(p).length > 1).reduce((a, p) => a + num(p, "conversions"), 0) / total;
  const working: Model = multiShare >= 0.35 ? "Data-driven" : "Last click";
  const under = swing.filter((s) => s.dd > s.last * 1.25 && s.dd - s.last > total * 0.03);
  const over = swing.filter((s) => s.last > s.dd * 1.2 && s.last - s.dd > total * 0.03);
  const roasCell = (c: string, m: Model) => { const sp = spend.get(c); return sp ? table.get(c)![m].rev / sp : null; };
  return {
    summary: `${fmt(paths.filter((p) => steps(p).length > 1).reduce((a, p) => a + num(p, "conversions"), 0) / total, "pct")} of sales involve more than one channel (average ${avgTouch.toFixed(1)} touches), so the model you pick moves real budget. ${under.map((u) => u.c).join(" and ") || "Upper-funnel channels"} ${under.length > 1 ? "look" : "looks"} weaker under last click than ${under.length > 1 ? "they are" : "it is"}; ${over.map((o) => o.c).join(" and ") || "closing channels"} ${over.length > 1 ? "look" : "looks"} better.`,
    kpis: [
      { label: "Conversions analysed", value: fmt(total, "num") },
      { label: "Multi-touch share", value: fmt(paths.filter((p) => steps(p).length > 1).reduce((a, p) => a + num(p, "conversions"), 0) / total, "pct") },
      { label: "Average touches", value: avgTouch.toFixed(1) },
      { label: "Recommended working model", value: working },
    ],
    findings: [
      ...under.map((u) => ({ severity: "high" as const, title: `${u.c} is undervalued by last click`, detail: `Last click gives it ${Math.round(u.last)} conversions; first click ${Math.round(u.first)}; data-driven ${Math.round(u.dd)}. It starts journeys that other channels finish. Don't cut it on last-click ROAS.` })),
      ...over.map((o) => ({ severity: "medium" as const, title: `${o.c} is over-credited by last click`, detail: `Last click: ${Math.round(o.last)} conversions; data-driven: ${Math.round(o.dd)}. Many of these buyers found you elsewhere first. Before adding budget, test it with a holdout.` })),
      { severity: "low", title: `Use ${working} as your working model`, detail: working === "Data-driven" ? `With ${fmt(multiShare, "pct")} of sales touching 2+ channels, a model that shares credit by each channel's real contribution beats any fixed rule. Here it's computed with Shapley values (each channel's average extra contribution across every combination it appears in).` : "Most sales are single-touch, so last click is a fair summary." },
    ],
    blocks: [
      { kind: "table", title: "Conversions credited to each channel, by model", columns: [{ key: "c", label: "Channel" }, ...MODELS.map((m) => ({ key: m, label: m, format: "num" as const }))],
        rows: chans.map((c) => ({ c, ...Object.fromEntries(MODELS.map((m) => [m, table.get(c)![m].conv])) })) },
      { kind: "table", title: "ROAS by model (paid channels)", note: "Revenue credited ÷ the channel's spend over the same 90 days.", columns: [{ key: "c", label: "Channel" }, ...MODELS.map((m) => ({ key: m, label: m, format: "x" as const }))],
        rows: chans.filter((c) => spend.has(c)).map((c) => ({ c, ...Object.fromEntries(MODELS.map((m) => [m, roasCell(c, m)])) })) },
      { kind: "bar", title: "How much credit swings with the model", note: "Gap between a channel's highest and lowest credited conversions. Big gaps mean its role is misunderstood.", format: "num", items: swing.map((s) => ({ label: s.c, value: s.max - s.min, sub: `${Math.round(s.min)}–${Math.round(s.max)} conversions` })) },
    ],
  };
}

export function conversionPaths(d: Data): SkillResult {
  const paths = d.conversion_paths ?? [];
  const funnel = d.funnel ?? [];
  if (!paths.length && !funnel.length) return empty("No path or funnel data yet.");
  const total = paths.reduce((a, p) => a + num(p, "conversions"), 0);
  const merged = [...groupBy(paths, (p) => steps(p).join(" > ")).entries()].map(([path, rs]) => ({
    path, conv: rs.reduce((a, r) => a + num(r, "conversions"), 0), rev: rs.reduce((a, r) => a + num(r, "revenue"), 0),
    days: rs.reduce((a, r) => a + num(r, "days") * num(r, "conversions"), 0) / Math.max(1, rs.reduce((a, r) => a + num(r, "conversions"), 0)),
    touches: steps(rs[0]).length,
  })).sort((a, b) => b.conv - a.conv);
  const roles = new Map<string, { opener: number; middle: number; closer: number; solo: number }>();
  for (const p of paths) {
    const s = steps(p);
    s.forEach((c, i) => {
      const e = roles.get(c) ?? { opener: 0, middle: 0, closer: 0, solo: 0 };
      if (s.length === 1) e.solo += num(p, "conversions");
      else if (i === 0) e.opener += num(p, "conversions");
      else if (i === s.length - 1) e.closer += num(p, "conversions");
      else e.middle += num(p, "conversions");
      roles.set(c, e);
    });
  }
  const segs = [...groupBy(paths, (p) => str(p, "segment") || "All").entries()].map(([seg, rs]) => ({ seg, conv: rs.reduce((a, r) => a + num(r, "conversions"), 0), days: rs.reduce((a, r) => a + num(r, "days") * num(r, "conversions"), 0) / Math.max(1, rs.reduce((a, r) => a + num(r, "conversions"), 0)) }));
  // Funnel drop-offs: each step's pass rate vs the same step for all traffic
  const STEPS = [["sessions", "product_views", "Visit → product"], ["product_views", "add_to_cart", "Product → cart"], ["add_to_cart", "checkout", "Cart → checkout"], ["checkout", "purchases", "Checkout → purchase"]] as const;
  const allRate = STEPS.map(([a, b]) => div(funnel.reduce((x, r) => x + num(r, b), 0), funnel.reduce((x, r) => x + num(r, a), 0)) ?? 0);
  const aov = div(paths.reduce((a, p) => a + num(p, "revenue"), 0), total) ?? 50;
  const leaks = funnel.flatMap((r) => STEPS.map(([a, b, label], i) => {
    const rate = div(num(r, b), num(r, a)) ?? 0;
    const lost = Math.max(0, num(r, a) * (allRate[i] - rate));
    // a lost visitor at step i is worth the rest of the funnel's conversion
    const rest = STEPS.slice(i + 1).reduce((x, _, j) => x * allRate[i + 1 + j], 1);
    return { who: `${str(r, "source")} · ${str(r, "device")}`, label, rate, norm: allRate[i], lostRev: lost * rest * aov };
  })).filter((x) => x.rate < x.norm * 0.8).sort((a, b) => b.lostRev - a.lostRev);
  const multi = merged.filter((m) => m.touches > 1).reduce((a, m) => a + m.conv, 0) / (total || 1);
  return {
    summary: `${fmt(multi, "pct")} of sales take more than one touch; the most common route is ${merged[0]?.path ?? "–"}. ${leaks[0] ? `The costliest leak is ${leaks[0].label.toLowerCase()} for ${leaks[0].who} traffic (${fmt(leaks[0].rate, "pct")} vs ${fmt(leaks[0].norm, "pct")} for everyone), worth about ${fmt(leaks[0].lostRev, "usd")} a month.` : ""}`,
    kpis: [
      { label: "Multi-touch sales", value: fmt(multi, "pct") },
      ...segs.map((s) => ({ label: `Days to buy (${s.seg.toLowerCase()})`, value: s.days.toFixed(1) })),
      { label: "Revenue lost to leaks", value: `${fmt(leaks.reduce((a, l) => a + l.lostRev, 0), "usd")}/mo`, tone: "bad" as const },
    ],
    findings: [
      ...leaks.slice(0, 4).map((l): Finding => ({ severity: l.lostRev > 5000 ? "high" : "medium", title: `${l.label} leak: ${l.who}`, detail: `${fmt(l.rate, "pct")} make it through vs ${fmt(l.norm, "pct")} across all traffic. ${/checkout/i.test(l.label) ? "Check the checkout on that device: payment options, forced account creation, surprise shipping cost." : /cart/i.test(l.label) ? "The product page isn't convincing this traffic: check that the ad's promise matches the page." : "The landing page isn't holding this traffic."}`, impact: `${fmt(l.lostRev, "usd")} a month` })),
      ...[...roles.entries()].filter(([, r]) => r.opener > (r.closer + r.solo) * 1.5).map(([c]) => ({ severity: "low" as const, title: `${c} opens journeys`, detail: "Most of its sales are finished by another channel. Judge it on first-touch or data-driven credit, not last click." })),
    ],
    blocks: [
      { kind: "table", title: "Top conversion paths", columns: [{ key: "path", label: "Path" }, { key: "conv", label: "Conversions", format: "num" }, { key: "share", label: "Share", format: "pct" }, { key: "days", label: "Days to buy", format: "dec" }, { key: "aov", label: "Order value", format: "usd2" }],
        rows: merged.slice(0, 12).map((m) => ({ path: m.path, conv: m.conv, share: m.conv / total, days: m.days, aov: m.rev / m.conv })) },
      { kind: "table", title: "Each channel's role", columns: [{ key: "c", label: "Channel" }, { key: "opener", label: "Starts", format: "num" }, { key: "middle", label: "Assists", format: "num" }, { key: "closer", label: "Finishes", format: "num" }, { key: "solo", label: "Only touch", format: "num" }],
        rows: [...roles.entries()].map(([c, r]) => ({ c, ...r })) },
      ...(funnel.length ? [{ kind: "heatmap" as const, title: "Funnel pass rates by source and device", note: "Green = better than your average at that step.", format: "pct" as const,
        rows: funnel.map((r) => `${str(r, "source")} · ${str(r, "device")}`), cols: STEPS.map((s) => s[2]),
        values: funnel.map((r) => STEPS.map(([a, b]) => div(num(r, b), num(r, a)))), scale: "high-good" as const }] : []),
    ],
  };
}

const BUCKET_END: Record<string, number> = { "0": 0, "1": 1, "2-3": 3, "4-7": 7, "8-14": 14, "15-30": 30, "31-60": 60, "61-90": 90 };
const bucketEnd = (b: string) => BUCKET_END[b] ?? Number(b.split("-").pop()?.replace(/\D/g, "")) ?? 0;

export function retargetingWindow(d: Data): SkillResult {
  const rows = d.conversion_lag ?? [];
  if (!rows.length) return empty("No conversion-lag data yet.");
  const segs = [...groupBy(rows, (r) => str(r, "source")).entries()].map(([source, rs]) => {
    const b = [...rs].sort((x, y) => bucketEnd(str(x, "bucket")) - bucketEnd(str(y, "bucket")));
    const total = b.reduce((a, r) => a + num(r, "conversions"), 0);
    let cum = 0;
    const curve = b.map((r) => { cum += num(r, "conversions"); return { bucket: str(r, "bucket"), end: bucketEnd(str(r, "bucket")), cum: cum / total, conv: num(r, "conversions"), spend: num(r, "spend") }; });
    const win = curve.find((c) => c.cum >= 0.8)?.end ?? curve.at(-1)!.end;
    const window = [7, 14, 30, 45, 60, 90].find((w) => w >= win) ?? 90;
    const current = num(rs[0], "current_window") || 30;
    const beyond = curve.filter((c) => c.end > window && c.end <= Math.max(current, window));
    const wastedSpend = window < current ? beyond.reduce((a, c) => a + c.spend, 0) : 0;
    const missed = window > current ? curve.filter((c) => c.end > current && c.end <= window).reduce((a, c) => a + c.conv, 0) : 0;
    const confidence = total >= 500 ? "High" : total >= 150 ? "Medium" : "Low";
    return { source, total, curve, window, current, wastedSpend, missed, confidence, within7: curve.filter((c) => c.end <= 7).at(-1)?.cum ?? 0 };
  });
  return {
    summary: segs.map((s) => `${s.source} visitors: ${s.window === s.current ? `keep ${s.current} days` : `${s.window < s.current ? "shorten" : "lengthen"} ${s.current} → ${s.window} days`}`).join("; ") + `. One window for everyone ${segs.some((s) => s.window < s.current) ? "wastes spend on fast deciders and" : ""}${segs.some((s) => s.window > s.current) ? " drops slow deciders too early" : ""}.`,
    kpis: [
      ...segs.map((s) => ({ label: `${s.source}: best window`, value: `${s.window} days`, hint: `${fmt(s.within7, "pct")} buy within 7 days · now ${s.current}` })),
      { label: "Spend to free up", value: `${fmt(segs.reduce((a, s) => a + s.wastedSpend, 0) / 3, "usd")}/mo`, tone: "good" as const },
    ],
    findings: segs.filter((s) => s.window !== s.current).map((s) => ({
      severity: s.window < s.current ? "high" : "medium",
      title: `${s.window < s.current ? "Shorten" : "Lengthen"} the retargeting window for ${s.source} visitors to ${s.window} days`,
      detail: s.window < s.current
        ? `80% of their purchases happen within ${s.window} days. Days ${s.window + 1}–${s.current} keep showing ads to people who've moved on. Bid highest in days 0–3, about −30% in days 4–${s.window}.`
        : `Only ${fmt(s.curve.find((c) => c.end >= s.current)?.cum ?? 0, "pct")} of their purchases happen within your ${s.current}-day window; ${Math.round(s.missed)} sales in 90 days come later. Add a ${s.current + 1}–${s.window}-day audience with lower bids (−40%).`,
      impact: s.wastedSpend ? `${fmt(s.wastedSpend / 3, "usd")} a month` : `+${Math.round(s.missed / 3)} sales a month reachable`,
    })),
    blocks: [
      { kind: "line", title: "Share of purchases made by day N, by first-visit source", format: "pct", x: segs[0].curve.map((c) => `≤${c.end}d`), series: segs.map((s) => ({ name: s.source, values: s.curve.map((c) => c.cum) })) },
      { kind: "table", title: "Recommended windows and recency bids", columns: [{ key: "source", label: "Source" }, { key: "current", label: "Now", format: "num" }, { key: "window", label: "Recommended (days)", format: "num" }, { key: "bids", label: "Bid by recency" }, { key: "confidence", label: "Confidence" }],
        rows: segs.map((s) => ({ source: s.source, current: s.current, window: s.window, bids: s.window <= 14 ? "Days 0–3: +20% · 4–7: base · 8+: −30%" : "Days 0–7: +15% · 8–30: base · 31+: −40%", confidence: s.confidence })) },
    ],
  };
}

// ---- A/B tests -----------------------------------------------------------------------------
const Z = 1.96, ZB = 0.84;
/** Smallest lift a test is sized to detect (relative). */
export const MDE = 0.15;
export function sampleSize(p: number, relMde: number) {
  const delta = p * relMde;
  return Math.ceil((2 * (Z + ZB) ** 2 * p * (1 - p)) / (delta * delta));
}
function phi(z: number) { // standard normal CDF
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const d = 0.3989423 * Math.exp(-z * z / 2);
  const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return z > 0 ? 1 - p : p;
}
export function compare(nA: number, cA: number, nB: number, cB: number) {
  const pA = cA / nA, pB = cB / nB;
  const se = Math.sqrt(pA * (1 - pA) / nA + pB * (1 - pB) / nB);
  const z = se ? (pB - pA) / se : 0;
  const p = 2 * (1 - phi(Math.abs(z)));
  const lift = pA ? pB / pA - 1 : 0;
  const ciLo = pA ? (pB - pA - Z * se) / pA : 0, ciHi = pA ? (pB - pA + Z * se) / pA : 0;
  const power = phi(Math.abs(pB - pA) / (se || 1) - Z);
  return { pA, pB, z, p, lift, ciLo, ciHi, power, sig: p < 0.05 };
}
export function readTests(d: Data) {
  return [...groupBy(d.experiments ?? [], (r) => str(r, "test")).entries()].map(([test, rs]) => {
    const get = (variant: RegExp, seg = "All") => rs.find((r) => variant.test(str(r, "variant")) && (str(r, "segment") || "All").toLowerCase() === seg.toLowerCase());
    const ctl = get(/control|^a$/i), vb = rs.find((r) => !/control|^a$/i.test(str(r, "variant")) && (str(r, "segment") || "All").toLowerCase() === "all");
    const start = str(rs[0], "start"), end = str(rs[0], "end");
    const days = Math.max(1, Math.round((Date.parse(end) - Date.parse(start)) / 86_400_000));
    const segs = [...new Set(rs.map((r) => str(r, "segment")).filter((s) => s && s.toLowerCase() !== "all"))];
    if (!ctl || !vb) return null;
    const c = compare(num(ctl, "users"), num(ctl, "conversions"), num(vb, "users"), num(vb, "conversions"));
    const need = sampleSize(c.pA, MDE);
    const segRows = segs.map((s) => {
      const a = get(/control|^a$/i, s), b = rs.find((r) => r !== a && str(r, "segment") === s && !/control|^a$/i.test(str(r, "variant")));
      return a && b ? { seg: s, nA: num(a, "users"), nB: num(b, "users"), ...compare(num(a, "users"), num(a, "conversions"), num(b, "users"), num(b, "conversions")) } : null;
    }).filter((x): x is NonNullable<typeof x> => x !== null);
    // Sample-ratio mismatch inside segments: the variants' segment mix should be the same
    const srm = segRows.some((s) => Math.abs(s.nA / num(ctl, "users") - s.nB / num(vb, "users")) > 0.05);
    const rpuA = num(ctl, "revenue") / num(ctl, "users"), rpuB = num(vb, "revenue") / num(vb, "users");
    return { test, hypothesis: str(rs[0], "hypothesis"), metric: str(rs[0], "metric") || "Conversion rate", start, end, days, nA: num(ctl, "users"), nB: num(vb, "users"), variant: str(vb, "variant"), ...c, need, segRows, srm, rpuA, rpuB };
  }).filter((x): x is NonNullable<typeof x> => x !== null);
}
function verdict(t: ReturnType<typeof readTests>[number]) {
  if (t.srm) return { call: "Don't trust yet", tone: "bad" as const, why: "The two groups got a different mix of mobile and desktop users, so the split wasn't random. Fix the split and rerun." };
  if (t.days < 14 || Math.min(t.nA, t.nB) < t.need) return { call: "Keep running", tone: undefined, why: `${t.days < 14 ? `Only ${t.days} days (14 minimum to cover two of every weekday). ` : ""}${Math.min(t.nA, t.nB) < t.need ? `Has ${fmt(Math.min(t.nA, t.nB), "num")} users per side of the ${fmt(t.need, "num")} needed to spot a 15% change.` : ""}` };
  if (t.sig) return { call: t.lift > 0 ? `${t.variant} wins` : "Control wins", tone: "good" as const, why: `Lift ${fmt(t.lift, "pct")} (95% range ${fmt(t.ciLo, "pct")} to ${fmt(t.ciHi, "pct")}), p = ${t.p.toFixed(3)}.` };
  return { call: "No real difference", tone: undefined, why: `Enough data, but the ${fmt(t.lift, "pct")} gap is within normal noise (p = ${t.p.toFixed(2)}). Keep the cheaper or simpler version.` };
}

export function abSetup(d: Data): SkillResult {
  const tests = readTests(d);
  const base = tests.length ? tests.reduce((a, t) => a + t.pA, 0) / tests.length : 0.025;
  const traffic = tests.length ? Math.max(...tests.map((t) => (t.nA + t.nB) / t.days)) : 2000;
  const plan = [0.05, 0.1, 0.15, 0.2, 0.3].map((m) => ({ mde: m, n: sampleSize(base, m), days: Math.max(14, Math.ceil((sampleSize(base, m) * 2) / traffic)) }));
  return {
    summary: tests.length ? `${tests.length} tests on file. ${tests.filter((t) => verdict(t).call === "Keep running").length} still need more data before anyone calls a winner. For the next test, at your ${fmt(base, "pct")} conversion rate and ~${fmt(traffic, "num")} users a day, spotting a 15% lift takes ${fmt(plan[2].n, "num")} users per version (${plan[2].days} days).` : "No tests yet. Use the planner below before you start one.",
    kpis: [
      { label: "Baseline conversion rate", value: fmt(base, "pct") },
      { label: "Users / day available", value: fmt(traffic, "num") },
      { label: "Needed for a 15% lift", value: `${fmt(plan[2].n, "num")}/version`, hint: `${plan[2].days} days` },
    ],
    findings: tests.map((t) => { const v = verdict(t); return { severity: v.call === "Don't trust yet" ? "high" : v.call === "Keep running" ? "medium" : "low", title: `${t.test}: ${v.call}`, detail: `${v.why} ${t.days > 0 && v.call === "Keep running" ? `At the current pace it reaches the sample in about ${Math.max(0, Math.ceil((t.need - Math.min(t.nA, t.nB)) / ((t.nA + t.nB) / 2 / t.days)))} more days. Don't stop early: checking daily and stopping at the first "win" makes false winners up to 4× more likely.` : ""}` }; }),
    blocks: [
      { kind: "table", title: "Plan your next test: how big a change can you detect?", note: "95% confidence, 80% power, two versions split 50/50.", columns: [{ key: "mde", label: "Smallest lift worth finding", format: "pct" }, { key: "n", label: "Users per version", format: "num" }, { key: "days", label: "Days at your traffic", format: "num" }], rows: plan },
      { kind: "table", title: "Running and finished tests", columns: [{ key: "test", label: "Test" }, { key: "days", label: "Days", format: "num" }, { key: "progress", label: "Sample reached", format: "pct" }, { key: "lift", label: "Lift so far", format: "pct" }, { key: "call", label: "Call" }],
        rows: tests.map((t) => ({ test: t.test, days: t.days, progress: Math.min(1, Math.min(t.nA, t.nB) / t.need), lift: t.lift, call: verdict(t).call })) },
      { kind: "text", title: "Test design checklist", body: ["Write the hypothesis and the one metric that decides it before launch.", "Run at least 14 days and until each version reaches the sample size above, whichever is later.", "Split traffic randomly and check both versions get the same mix of devices and sources.", "No other big changes (prices, promos, budgets) in the same audience during the test."] },
    ],
  };
}

export function abAnalyzer(d: Data): SkillResult {
  const tests = readTests(d);
  if (!tests.length) return empty("No test results yet.");
  return {
    summary: tests.map((t) => `${t.test}: ${verdict(t).call}`).join(". ") + ".",
    kpis: tests.slice(0, 4).map((t) => ({ label: t.test.length > 34 ? t.test.slice(0, 32) + "…" : t.test, value: `${t.lift >= 0 ? "+" : ""}${fmt(t.lift, "pct")}`, tone: verdict(t).tone, hint: verdict(t).call })),
    findings: tests.flatMap((t): Finding[] => {
      const v = verdict(t);
      const out: Finding[] = [{ severity: v.call === "Don't trust yet" ? "high" : v.tone === "good" ? "low" : "medium", title: `${t.test}: ${v.call}`, detail: v.why }];
      if (t.sig && !t.srm && Math.sign(t.rpuB - t.rpuA) !== Math.sign(t.pB - t.pA)) out.push({ severity: "medium", title: `${t.test}: more orders, less money`, detail: `Revenue per user moved the other way (${fmt(t.rpuA, "usd2")} → ${fmt(t.rpuB, "usd2")}). Decide on revenue, not just the conversion rate.` });
      for (const s of t.segRows) if (Math.sign(s.lift) !== Math.sign(t.lift) && Math.abs(s.lift) > 0.1) out.push({ severity: "low", title: `${t.test}: ${s.seg} goes the other way`, detail: `${s.seg}: ${fmt(s.lift, "pct")} vs ${fmt(t.lift, "pct")} overall${s.sig ? " (significant)" : " (could be noise)"}.` });
      return out;
    }),
    blocks: tests.flatMap((t) => [
      { kind: "table" as const, title: t.test, note: t.hypothesis || undefined, columns: [{ key: "seg", label: "Segment" }, { key: "a", label: "Control", format: "pct" as const }, { key: "b", label: t.variant, format: "pct" as const }, { key: "lift", label: "Lift", format: "pct" as const }, { key: "sig", label: "Significant?" }],
        rows: [{ seg: "All users", a: t.pA, b: t.pB, lift: t.lift, sig: t.sig ? "Yes (95%)" : "No" }, ...t.segRows.map((s) => ({ seg: s.seg, a: s.pA, b: s.pB, lift: s.lift, sig: s.sig ? "Yes" : "No" }))] },
      { kind: "text" as const, title: `${t.test}: the details`, body: [
        `Runtime ${t.days} days ${t.days >= 14 ? "✓" : "(under 14)"} · Sample ${fmt(t.nA, "num")} / ${fmt(t.nB, "num")} of ${fmt(t.need, "num")} needed ${Math.min(t.nA, t.nB) >= t.need ? "✓" : "✗"} · Split ${t.srm ? "uneven across devices ✗" : "even ✓"}.`,
        `Z = ${t.z.toFixed(2)}, p = ${t.p.toFixed(3)}, 95% range for the lift ${fmt(t.ciLo, "pct")} to ${fmt(t.ciHi, "pct")}, power ${fmt(t.power, "pct")}.`,
        t.sig ? `Why it may have worked: the variant changes what people see first (${t.hypothesis ? t.hypothesis.split(/[.!]/)[0].toLowerCase() : "the main message"}). Next: push the winning element further (a stronger version of it) and try it on another placement.` : `Next: test a bolder change. Small tweaks rarely move conversion by the 15%+ you can detect at this traffic.`,
      ] },
    ]),
  };
}
