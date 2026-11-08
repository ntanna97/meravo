// Skills reports built from data the brand already gave Meravo (pure, unit-tested), so the skills don't
// ask for the same thing twice:
// - "Spend and results by channel" gets a TikTok Ads line from the TikTok Ads spend export (Economics).
// - "Store sales by day" falls back to TikTok Shop orders when no store report is uploaded or connected.
// - "Brand inputs" is written from Brand memory, Products, verified claims and Competitors.
import type { Row } from "./types.ts";

export type AdSpendRow = { day: string; campaign: string; spend_usd: number | string; impressions: number | string | null; clicks: number | string | null; conversions: number | string | null; gmv_usd: number | string | null; uploaded_at: string };
const n = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const r2 = (x: number) => Math.round(x * 100) / 100;

/** TikTok Ads spend export → one "TikTok Ads" row per day (newest upload wins per day × campaign, like Economics). */
export function tiktokChannelDaily(rows: AdSpendRow[]): Row[] {
  const newest = new Map<string, AdSpendRow>();
  for (const r of rows) {
    const k = `${r.day}\u0001${r.campaign}`;
    const have = newest.get(k);
    if (!have || r.uploaded_at > have.uploaded_at) newest.set(k, r);
  }
  const byDay = new Map<string, Row>();
  for (const r of newest.values()) {
    const o = byDay.get(r.day) ?? { date: r.day, channel: "TikTok Ads", spend: 0, impressions: 0, clicks: 0, conversions: 0, revenue: 0 };
    o.spend = r2(n(o.spend) + n(r.spend_usd));
    o.impressions = n(o.impressions) + n(r.impressions);
    o.clicks = n(o.clicks) + n(r.clicks);
    o.conversions = n(o.conversions) + n(r.conversions);
    o.revenue = r2(n(o.revenue) + n(r.gmv_usd));
    byDay.set(r.day, o);
  }
  return [...byDay.values()].sort((a, b) => String(a.date).localeCompare(String(b.date)));
}

/** Adds the TikTok Ads line to a channel report, unless the report already has a TikTok channel. */
export function withTikTok(channelRows: Row[], tiktok: Row[]): Row[] {
  if (!tiktok.length || channelRows.some((r) => /tiktok/i.test(String(r.channel ?? "")))) return channelRows;
  return [...channelRows, ...tiktok];
}

/** economics_daily() → store sales by day from TikTok Shop orders (new-customer sales aren't in that export). */
export function shopStoreDaily(days: { day: string; orders: number | string; net_sales: number | string }[]): Row[] {
  return days.filter((d) => n(d.orders) > 0 || n(d.net_sales) > 0)
    .map((d) => ({ date: d.day, revenue: r2(n(d.net_sales)), orders: n(d.orders), new_customer_revenue: 0 }))
    .sort((a, b) => String(a.date).localeCompare(String(b.date)));
}

export type BrandFacts = {
  brand: string;
  profile: { positioning: string | null; target_audience: string | null; tone_of_voice: string | null; notes: string | null } | null;
  products: { name: string; category: string | null; price_cents: number | null; ingredients: string | null; description: string | null }[];
  verifiedClaims: { product: string; claim_text: string }[];
  competitors: { name: string | null; handle: string | null }[];
};

/** Brand memory + catalogue → the Field / Value rows the writing and AI-visibility skills read. Only what the brand entered. */
export function brandInputs(f: BrandFacts): Row[] {
  if (!f.profile?.positioning && !f.profile?.target_audience && f.products.length === 0) return [];
  const uniq = (xs: string[]) => [...new Set(xs.map((x) => x.trim()).filter(Boolean))];
  const ingredients = uniq(f.products.flatMap((p) => (p.ingredients ?? "").split(/[,;\n]/)).map((x) => x.replace(/\s*\(.*?\)\s*/g, " ").trim()).filter((x) => x.length <= 40)).slice(0, 12);
  const rows: [string, string][] = [
    ["Brand", f.brand],
    ["Category", uniq(f.products.map((p) => p.category ?? "")).join("; ")],
    ["Hero product", f.products[0]?.name ?? ""],
    ["Target customer", f.profile?.target_audience ?? ""],
    ["Positioning", f.profile?.positioning ?? ""],
    ["Tone of voice", f.profile?.tone_of_voice ?? ""],
    ["Proof points", uniq(f.verifiedClaims.map((c) => c.claim_text)).slice(0, 8).join("; ")],
    ["Competitors", uniq(f.competitors.map((c) => c.name || (c.handle ? `@${c.handle}` : ""))).join("; ")],
    ["Ingredients", ingredients.join("; ")],
    ["Products", f.products.slice(0, 10).map((p) => `${p.name}${p.ingredients ? `: ${p.ingredients.split(/[,;\n]/).slice(0, 3).map((x) => x.trim()).join(", ")}` : ""}`).join("; ")],
    ["Pillar content", [f.profile?.positioning, ...f.products.slice(0, 3).map((p) => p.description)].filter(Boolean).join(" ")],
    ...f.products.filter((p) => p.price_cents).map((p) => [`Fact: ${p.name} price`, `$${(p.price_cents! / 100).toFixed(2).replace(/\.00$/, "")}`] as [string, string]),
  ];
  return rows.filter(([, v]) => v).map(([field, value]) => ({ field, value: value.slice(0, 20_000) }));
}
