// SKU prioritization (PRD P2 · L1): "port these SKUs first, and here's why". Pure, unit-tested, no AI, so every
// number on the page can be explained. Method (proposed in the PRD): sales velocity across Amazon + DTC, margin after
// TikTok Shop fees, trend, claims readiness, and how complete the product facts are.

export const RANK_VERSION = 1;
export const WEIGHTS = { sales: 35, margin: 25, claims: 20, trend: 10, facts: 10 } as const;
/** TikTok Shop's referral fee for beauty is a few percent plus payment costs; used only when the brand hasn't set one. */
export const DEFAULT_FEE_PCT = 8;

export type RankProduct = {
  id: string; name: string; price_cents: number | null; unit_cost_cents: number | null;
  verified_claims: number; facts_percent: number; // 0–100 from productScore()
};
export type RankSales = { product_id: string | null; channel: "amazon" | "dtc"; period_start: string; period_end: string; units: number; sales: number; returns: number | null; upload_rank: number };
export type Ranked = {
  product_id: string; name: string; score: number; monthly_units: number; monthly_sales: number;
  channels: ("amazon" | "dtc")[]; margin: number | null; trend: number | null; return_rate: number | null;
  verified_claims: number; reasons: string[]; blockers: string[]; parts: Record<keyof typeof WEIGHTS, number>;
};

const days = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000) + 1;
const clamp = (x: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x));
const usd = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
const pct = (n: number) => `${Math.round(n * 100)}%`;
const chName = (chs: ("amazon" | "dtc")[]) => chs.map((c) => (c === "amazon" ? "Amazon" : "website")).join(" + ");

/**
 * `sales` = rows from the newest upload of each channel (upload_rank 0) and optionally the one before (upload_rank 1),
 * used only for the trend. Products with no sales still rank (on margin, claims and facts) so new launches aren't hidden.
 */
export function rankSkus(products: RankProduct[], sales: RankSales[], feePct: number | null): Ranked[] {
  const fee = (feePct ?? DEFAULT_FEE_PCT) / 100;
  const rate = (rows: RankSales[]) => {
    // Per channel: units and sales per 30 days over the period that channel's upload covers.
    const byCh = new Map<string, { units: number; sales: number; returns: number; hasReturns: boolean; start: string; end: string }>();
    for (const r of rows) {
      const c = byCh.get(r.channel) ?? { units: 0, sales: 0, returns: 0, hasReturns: false, start: r.period_start, end: r.period_end };
      c.units += r.units; c.sales += r.sales;
      if (r.returns !== null) { c.returns += r.returns; c.hasReturns = true; }
      if (r.period_start < c.start) c.start = r.period_start;
      if (r.period_end > c.end) c.end = r.period_end;
      byCh.set(r.channel, c);
    }
    let units = 0, salesSum = 0, returns = 0, unitsWithReturns = 0;
    const salesByChannel = new Map<string, number>();
    for (const [ch, c] of byCh) {
      const k = 30 / days(c.start, c.end);
      units += c.units * k; salesSum += c.sales * k;
      salesByChannel.set(ch, c.sales * k);
      if (c.hasReturns) { returns += c.returns; unitsWithReturns += c.units; }
    }
    return { units, sales: salesSum, salesByChannel, channels: [...byCh.keys()] as ("amazon" | "dtc")[], returnRate: unitsWithReturns > 0 ? returns / unitsWithReturns : null };
  };

  const base = products.map((p) => {
    const now = rate(sales.filter((s) => s.product_id === p.id && s.upload_rank === 0));
    const before = rate(sales.filter((s) => s.product_id === p.id && s.upload_rank === 1));
    const price = now.units > 0 ? now.sales / now.units : p.price_cents !== null ? p.price_cents / 100 : null;
    const margin = price && p.unit_cost_cents !== null ? (price * (1 - fee) - p.unit_cost_cents / 100) / price : null;
    // Trend compares like with like: only channels that have BOTH a newest and a previous upload
    // (adding website sales to "now" but not to "before" would fake growth).
    const both = [...now.salesByChannel.keys()].filter((ch) => before.salesByChannel.has(ch));
    const nowS = both.reduce((x, ch) => x + (now.salesByChannel.get(ch) ?? 0), 0);
    const beforeS = both.reduce((x, ch) => x + (before.salesByChannel.get(ch) ?? 0), 0);
    const trend = beforeS > 0 && nowS > 0 ? nowS / beforeS - 1 : null;
    const trendOn = both as ("amazon" | "dtc")[];
    return { p, now, price, margin, trend, trendOn };
  });

  // Sales score = position among this brand's SKUs (top seller = 1), so one huge SKU doesn't flatten the rest.
  const sorted = [...base].map((b) => b.now.sales).sort((a, b) => a - b);
  const salesPart = (v: number) => (v <= 0 || sorted.length < 2 ? (v > 0 ? 1 : 0) : sorted.filter((x) => x < v).length / (sorted.length - 1));

  return base
    .map(({ p, now, margin, trend, trendOn }) => {
      const parts = {
        sales: salesPart(now.sales),
        margin: margin === null ? 0.4 : clamp((margin - 0.2) / 0.5),
        claims: clamp(p.verified_claims / 3),
        trend: trend === null ? 0.5 : clamp(0.5 + trend),
        facts: clamp(p.facts_percent / 100),
      };
      const score = Math.round((Object.keys(WEIGHTS) as (keyof typeof WEIGHTS)[]).reduce((s, k) => s + parts[k] * WEIGHTS[k], 0));
      const reasons: string[] = [];
      const blockers: string[] = [];
      if (now.sales > 0) reasons.push(`Sells about ${Math.round(now.units).toLocaleString("en-US")} units (${usd(now.sales)}) a month on ${now.channels.map((c) => (c === "amazon" ? "Amazon" : "your website")).join(" + ")}`);
      else blockers.push("No Amazon or website sales uploaded for this product yet");
      if (margin !== null) (margin >= 0.35 ? reasons : blockers).push(margin >= 0.35 ? `${pct(margin)} margin after TikTok Shop fees` : `Only ${pct(margin)} margin after TikTok Shop fees, so watch discounts and commissions`);
      else blockers.push("Add a unit cost to see the margin after TikTok Shop fees");
      if (trend !== null) (trend >= 0 ? reasons : blockers).push(trend >= 0 ? `Growing: up ${pct(trend)} on the previous ${chName(trendOn)} report` : `Slowing: down ${pct(-trend)} on the previous ${chName(trendOn)} report`);
      if (p.verified_claims > 0) reasons.push(`${p.verified_claims} verified claim${p.verified_claims === 1 ? "" : "s"} ready for listings and briefs`);
      else blockers.push("Verify at least one claim before it can go into a listing or brief");
      if (p.facts_percent < 100) blockers.push(`Product facts ${p.facts_percent}% complete`);
      if (now.returnRate !== null && now.returnRate >= 0.08) blockers.push(`High return rate on your website (${pct(now.returnRate)})`);
      return {
        product_id: p.id, name: p.name, score, monthly_units: Math.round(now.units), monthly_sales: Math.round(now.sales * 100) / 100,
        channels: now.channels, margin: margin === null ? null : Math.round(margin * 1000) / 1000, trend: trend === null ? null : Math.round(trend * 1000) / 1000,
        return_rate: now.returnRate === null ? null : Math.round(now.returnRate * 1000) / 1000, verified_claims: p.verified_claims,
        reasons, blockers, parts,
      };
    })
    // SKUs with proven Amazon/DTC sales come first (that's the point of porting); untested ones follow, by score.
    .sort((a, b) => Number(b.monthly_sales > 0) - Number(a.monthly_sales > 0) || b.score - a.score || b.monthly_sales - a.monthly_sales || a.name.localeCompare(b.name));
}

/** The top-3 pilot: the first three in the ranking (proven sellers first). */
export const pilot = (ranked: Ranked[], n = 3): Ranked[] => ranked.slice(0, n);
