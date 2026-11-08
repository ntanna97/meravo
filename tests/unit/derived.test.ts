import assert from "node:assert/strict";
import { brandInputs, shopStoreDaily, tiktokChannelDaily, withTikTok } from "../../lib/skills/derived.ts";
import { applyDerived, pickStates } from "../../lib/skills/pick.ts";
import { dollars, pickHeadlines } from "../../lib/skills/headline-pick.ts";
import { channelMix } from "../../lib/skills/run/measure.ts";
import { promptPanel } from "../../lib/skills/run/visibility.ts";

// TikTok Ads spend → one channel row per day; the newest upload wins per day × campaign (like Economics).
const ads = tiktokChannelDaily([
  { day: "2026-11-01", campaign: "A", spend_usd: "10", impressions: 1000, clicks: 10, conversions: 1, gmv_usd: 40, uploaded_at: "2026-11-02" },
  { day: "2026-11-01", campaign: "A", spend_usd: "12", impressions: 1200, clicks: 12, conversions: 2, gmv_usd: 50, uploaded_at: "2026-11-05" },
  { day: "2026-11-01", campaign: "B", spend_usd: 5, impressions: null, clicks: null, conversions: null, gmv_usd: null, uploaded_at: "2026-11-02" },
]);
assert.deepEqual(ads, [{ date: "2026-11-01", channel: "TikTok Ads", spend: 17, impressions: 1200, clicks: 12, conversions: 2, revenue: 50 }]);
assert.equal(withTikTok([{ date: "2026-11-01", channel: "Google Search", spend: 1 }], ads).length, 2);
assert.equal(withTikTok([{ date: "2026-11-01", channel: "TikTok", spend: 1 }], ads).length, 1, "no double TikTok line");
assert.deepEqual(shopStoreDaily([{ day: "2026-11-01", orders: 3, net_sales: "90.5" }, { day: "2026-11-02", orders: 0, net_sales: 0 }]), [{ date: "2026-11-01", revenue: 90.5, orders: 3, new_customer_revenue: 0 }]);

// Brand memory → brand inputs the skills read (only what the brand entered).
const bi = brandInputs({
  brand: "Solenne Skin", profile: { positioning: "Barrier care for sensitive skin.", target_audience: "Women 25–40 with sensitive skin", tone_of_voice: "Calm", notes: null },
  products: [{ name: "Barrier Serum", category: "Serum", price_cents: 3200, ingredients: "Ceramides, Niacinamide (4%), Squalane", description: "A light serum." }],
  verifiedClaims: [{ product: "Barrier Serum", claim_text: "Fragrance-free" }], competitors: [{ name: "Dewpoint", handle: null }, { name: null, handle: "glowlab" }],
});
const get = (k: string) => bi.find((r) => r.field === k)?.value;
assert.equal(get("Brand"), "Solenne Skin");
assert.equal(get("Hero product"), "Barrier Serum");
assert.equal(get("Competitors"), "Dewpoint; @glowlab");
assert.equal(get("Ingredients"), "Ceramides; Niacinamide; Squalane");
assert.equal(get("Fact: Barrier Serum price"), "$32");
assert.equal(get("Offer"), undefined, "nothing invented");
assert.ok(promptPanel({ brand_inputs: bi }).some(([q]) => q === "Solenne Skin vs Dewpoint"), "AI visibility builds prompts from Brand memory");
assert.deepEqual(brandInputs({ brand: "X", profile: null, products: [], verifiedClaims: [], competitors: [] }), [], "empty brand memory → keep the sample");

// Which reports use Meravo's own data.
const saved = pickStates([
  { id: "1", feed: "store_daily", source: "sample", provider: null, file_name: null, row_count: 0, created_at: "2026-11-01" },
  { id: "2", feed: "channel_daily", source: "sync", provider: "google", file_name: null, row_count: 400, created_at: "2026-11-01" },
]);
const st = applyDerived(saved, { channel_daily: { rows: 60, from: "tiktok" }, store_daily: { rows: 60, from: "tiktok" }, brand_inputs: { rows: 10, from: "brand" } });
assert.equal(st.get("store_daily")!.source, "sample", "an explicit 'use the sample' stays");
assert.deepEqual([st.get("channel_daily")!.source, st.get("channel_daily")!.providers, st.get("channel_daily")!.rows], ["sync", ["google", "tiktok"], 460]);
assert.deepEqual([st.get("brand_inputs")!.source, st.get("brand_inputs")!.providers], ["meravo", ["brand"]]);
assert.equal(applyDerived(new Map(), { channel_daily: { rows: 0, from: "tiktok" } }).has("channel_daily"), false);

// A TikTok-only channel report still runs (it's 8 weeks, so TikTok is held as a channel still being tested).
const days = Array.from({ length: 60 }, (_, i) => ({ date: new Date(Date.UTC(2026, 8, 1 + i)).toISOString().slice(0, 10), channel: "TikTok Ads", spend: 100 + (i % 7) * 10, impressions: 10000, clicks: 100, conversions: 5, revenue: 400 + (i % 5) * 30 }));
assert.ok(channelMix({ channel_daily: days }).summary.length > 0);

// Today's skill items.
assert.equal(dollars("$1,240.50 a month"), 1240.5);
const heads = pickHeadlines([
  { slug: "a", skill: "A", result: { summary: "", kpis: [], blocks: [], findings: [{ severity: "medium", title: "m", detail: "", impact: "$900 a month" }, { severity: "high", title: "h", detail: "", impact: "$100 a month" }] } },
  { slug: "b", skill: "B", result: { summary: "", kpis: [], blocks: [], findings: [{ severity: "low", title: "l", detail: "" }] } },
  { slug: "c", skill: "C", result: { summary: "", kpis: [], blocks: [], findings: [{ severity: "high", title: "c", detail: "", impact: "$5,000 a month" }] } },
]);
assert.deepEqual(heads.map((h) => h.title), ["c", "h"], "most severe per skill, then biggest; low skipped");
console.log("derived ok");
