import assert from "node:assert/strict";
import Papa from "papaparse";
import { adSpendCsv, adsTestCsv, ordersCsv, seedOf, shopVideosCsv } from "../../lib/testkit/kit.ts";
import { guessVideoColumns, normalizeVideos } from "../../lib/briefs/videos.ts";
import { guessColumns, normalizeAds, normalizeOrders } from "../../lib/commerce/imports.ts";
import { guessResultColumns, normalizeResults } from "../../lib/experiments/results.ts";

const parse = (text: string) => Papa.parse<Record<string, string>>(text, { header: true, skipEmptyLines: true });
const today = Date.parse("2026-10-22T12:00:00Z");
const seed = seedOf("org-1");
const products = [{ name: "Dew Drop Serum", price_cents: 2800, sku: "DEW-30" }, { name: "Cloud Cream", price_cents: 3450 }];
const videos = [
  ...Array.from({ length: 10 }, (_, i) => ({ external_id: `73000000000000000${10 + i}`, author_handle: `ba_${i}`, caption: "=cmd before and after", posted_at: "2026-10-01T10:00:00Z", views: 100_000, hook_type: "before_after" })),
  ...Array.from({ length: 10 }, (_, i) => ({ external_id: `73000000000000001${10 + i}`, author_handle: `q_${i}`, caption: "what is this?", posted_at: "2026-10-02T10:00:00Z", views: 100_000, hook_type: "question" })),
  { external_id: "not-a-tiktok-id", author_handle: null, caption: null, posted_at: null, views: 5, hook_type: null },
];

// Same input → same file (so a re-download doesn't double-count anything).
assert.equal(shopVideosCsv(videos, products, ["7399999999999999999"], seed, today), shopVideosCsv(videos, products, ["7399999999999999999"], seed, today));

// 1. Shop videos round-trip through the real reader.
const sv = parse(shopVideosCsv(videos, products, ["7399999999999999999"], seed, today));
assert.ok(!sv.data.some((r) => Object.values(r).some((v) => /^=/.test(v))), "formula-looking text is defused");
const nv = normalizeVideos(sv.data, guessVideoColumns(sv.meta.fields ?? []));
assert.equal(nv.skipped.length, 0);
assert.equal(nv.videos.length, 21, "20 real videos + 1 creator post; bad ids skipped");
assert.ok(nv.videos.find((v) => v.tiktok_id === "7399999999999999999"), "creator posts are included for the prediction check");
const per1k = (h: string) => { const g = nv.videos.filter((v) => v.creator?.startsWith(h)); return g.reduce((s, v) => s + v.gmv, 0) / g.reduce((s, v) => s + v.views, 0) * 1000; };
assert.ok(per1k("ba_") > per1k("q_") * 1.4, "the hidden hook effect shows up in the sales");

// 2. Orders round-trip, no shopper details.
const od = parse(ordersCsv(products, 60, seed, today));
assert.ok(!(od.meta.fields ?? []).some((f) => /buyer|recipient|phone|address/i.test(f)), "no shopper columns");
const no = normalizeOrders(od.data, guessColumns(od.meta.fields ?? [], "shop_orders"));
assert.equal(no.skipped.length, 0);
assert.ok(no.lines.length > 150);
assert.ok(no.lines.every((l) => products.some((p) => p.name === l.product_name)));

// 3. Ad spend round-trip.
const ad = parse(adSpendCsv(60, seed, today));
const na = normalizeAds(ad.data, guessColumns(ad.meta.fields ?? [], "ad_spend"));
assert.equal(na.skipped.length, 0);
assert.equal(na.days.length, 120);

// 4. A/B test report round-trip; every row matches the test code.
const at = parse(adsTestCsv({ code: "MRV-ABC123", start_date: "2026-10-10", days: 7 }, seed, today));
const nr = normalizeResults(at.data, guessResultColumns(at.meta.fields ?? []), "MRV-ABC123");
assert.equal(nr.skipped.length, 0);
assert.equal(nr.unmatchedAdGroups.length, 0);
assert.equal(nr.rows.length, 14);
console.log("ALL TEST KIT TESTS PASSED");
