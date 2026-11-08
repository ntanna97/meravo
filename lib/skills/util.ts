import type { Fmt, Row } from "./types.ts";

export const num = (r: Row, k: string) => Number(r[k] ?? 0) || 0;
export const str = (r: Row, k: string) => String(r[k] ?? "");
export const sum = (rows: Row[], k: string) => rows.reduce((a, r) => a + num(r, k), 0);
export const div = (a: number, b: number) => (b > 0 ? a / b : null);

export function groupBy<T>(rows: T[], key: (r: T) => string) {
  const m = new Map<string, T[]>();
  for (const r of rows) {
    const k = key(r);
    const list = m.get(k);
    if (list) list.push(r);
    else m.set(k, [r]);
  }
  return m;
}

export type Totals = { cost: number; impressions: number; clicks: number; conversions: number; revenue: number };
export function totals(rows: Row[]): Totals {
  return {
    cost: sum(rows, "cost"),
    impressions: sum(rows, "impressions"),
    clicks: sum(rows, "clicks"),
    conversions: sum(rows, "conversions"),
    revenue: sum(rows, "revenue"),
  };
}
export const cpa = (t: Totals) => div(t.cost, t.conversions);
export const roas = (t: Totals) => div(t.revenue, t.cost);
export const ctr = (t: Totals) => div(t.clicks, t.impressions);
export const cvr = (t: Totals) => div(t.conversions, t.clicks);

export function fmt(v: number | null | undefined, f: Fmt): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return "–";
  switch (f) {
    case "usd":
      return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(v);
    case "usd2":
      return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v);
    case "pct":
      return v === 0 ? "0%" : `${(v * 100).toFixed(Math.abs(v) < 0.1 ? 1 : 0)}%`;
    case "x":
      return `${v.toFixed(2)}×`;
    case "dec":
      return v.toFixed(1);
    case "num":
      return new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }).format(v);
    default:
      return String(v);
  }
}

/** Per-day rows → map date → totals, sorted. */
export function byDate(rows: Row[]) {
  const g = groupBy(rows, (r) => str(r, "date"));
  return [...g.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([date, rs]) => ({ date, ...totals(rs) }));
}

export function median(xs: number[]) {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
export function mean(xs: number[]) {
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0;
}
export function sd(xs: number[]) {
  if (xs.length < 2) return 0;
  const m = mean(xs);
  return Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / (xs.length - 1));
}
/** Least-squares slope per step. */
export function slope(ys: number[]) {
  const n = ys.length;
  if (n < 2) return 0;
  const mx = (n - 1) / 2;
  const my = mean(ys);
  let a = 0, b = 0;
  ys.forEach((y, i) => { a += (i - mx) * (y - my); b += (i - mx) ** 2; });
  return b ? a / b : 0;
}
export const short = (d: string) => {
  const [, m, day] = d.split("-");
  return `${Number(m)}/${Number(day)}`;
};
