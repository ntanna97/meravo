import assert from "node:assert/strict";
import Papa from "papaparse";
import { adSpendCsv, adsTestCsv, amazonSalesCsv, ordersCsv, shopifyOrdersCsv, shopVideosCsv } from "../../lib/testkit/kit.ts";
import { amazonPeriod, datesInName, detectKind, importOrder, missingData, testCodes } from "../../lib/data/detect.ts";
import { cleanRow, guessColumnMap, applyColumnMap } from "../../lib/import/fields.ts";

const parse = (t: string) => Papa.parse<Record<string, string>>(t, { header: true, skipEmptyLines: true });
const kindOf = (t: string) => { const p = parse(t); return detectKind(p.meta.fields ?? [], p.data.slice(0, 50))?.kind ?? null; };
const today = Date.parse("2026-11-02T12:00:00Z");
const products = [{ name: "Dew Drop Serum", price_cents: 2800, sku: "DEW-30" }, { name: "Cloud Cream", price_cents: 3450 }];
const videos = [{ external_id: "7300000000000000010", author_handle: "a", caption: "x", posted_at: "2026-10-01T10:00:00Z", views: 100_000, hook_type: "question" }];

// Every file the in-app test kit makes is recognised as the right kind.
assert.equal(kindOf(amazonSalesCsv(products, 1)), "amazon_sales");
assert.equal(kindOf(shopifyOrdersCsv(products, 30, 1, today)), "dtc_sales");
assert.equal(kindOf(ordersCsv(products, 10, 1, today)), "shop_orders");
assert.equal(kindOf(adSpendCsv(10, 1, today)), "ad_spend");
assert.equal(kindOf(shopVideosCsv(videos, products, [], 1, today)), "shop_videos");
assert.equal(kindOf(adsTestCsv({ code: "MRV-ABC123", start_date: "2026-10-10", days: 7 }, 1, today)), "test_results");

// Product lists: Shopify export and a plain sheet; real Shopify uses "Cost per item".
const shopifyProducts = "Handle,Title,Body (HTML),Vendor,Product Type,Variant SKU,Variant Price,Cost per item\ndew,Dew Drop Serum,<p>Hi</p>,Us,Serum,DEW-30,28.00,6.10\n";
assert.equal(kindOf(shopifyProducts), "products");
assert.equal(kindOf("Product name,Price\nCloud Cream,$34.50\n"), "products");
const sp = parse(shopifyProducts);
const row = cleanRow(applyColumnMap(sp.data, guessColumnMap(sp.meta.fields ?? []))[0]);
assert.ok(row.ok && row.product.unit_cost_cents === 610 && row.product.price_cents === 2800, "unit cost read from Cost per item");
assert.ok(row.ok && cleanRow({ name: "X", cost: "cheap" }).ok, "bad cost = warning, row still added");

// Not a known export → null (the page asks), and an ad group report with no Meravo code isn't a test report.
assert.equal(kindOf("Name,Email,Phone\nA,a@example.com,1\n"), null);
assert.equal(kindOf("Ad group name,By Day,Cost,Impressions\nSpring sale,2026-10-01,$40,4000\n"), "ad_spend");
const tr = parse(adsTestCsv({ code: "MRV-ABC123", start_date: "2026-10-10", days: 3 }, 1, today));
assert.deepEqual(testCodes(tr.data, "Ad group name"), ["MRV-ABC123"]);

// Amazon dates: range in name → that range; Amazon's own download name → 30 days before; nothing → last 30 days.
assert.deepEqual(amazonPeriod("BusinessReport_2026-10-03_to_2026-11-01.csv", "2026-11-02"), { start: "2026-10-03", end: "2026-11-01", source: "file name" });
assert.deepEqual(amazonPeriod("BusinessReport-11-2-26.csv", "2026-11-05"), { start: "2026-10-03", end: "2026-11-01", source: "download date" });
assert.deepEqual(amazonPeriod("report.csv", "2026-11-02"), { start: "2026-10-03", end: "2026-11-01", source: "assumed" });
assert.deepEqual(amazonPeriod("amazon 20260903 20261002.csv", "2026-11-02"), { start: "2026-09-03", end: "2026-10-02", source: "file name" });
assert.equal(datesInName("v2-final 2026-13-40.csv").length, 0, "impossible dates ignored");

// Order: products first, Amazon oldest → newest, then the rest.
const order = importOrder([
  { kind: "ad_spend" as const, id: "a" }, { kind: "amazon_sales" as const, periodEnd: "2026-11-01", id: "new" },
  { kind: "products" as const, id: "p" }, { kind: "amazon_sales" as const, periodEnd: "2026-10-02", id: "old" },
]).map((x) => x.id);
assert.deepEqual(order, ["p", "old", "new", "a"]);

assert.equal(missingData({}, 0).length, 5);
assert.ok(missingData({ products: true }, 3).some((m) => m.text.includes("3 products")));
assert.equal(missingData({ products: true, amazon_sales: true, shop_orders: true, ad_spend: true, shop_videos: true }, 0).length, 0);
console.log("ALL DETECT TESTS PASSED");

// One drop zone for everything (review fixes, 2026-11-08): every Skills ad report is recognised as itself,
// and the TikTok / Shopify sample exports are still recognised as Meravo imports.
{
  const { detectAny } = await import("../../lib/data/detect.ts");
  const { FEEDS, toExport } = await import("../../lib/skills/feeds.ts");
  const { sampleData } = await import("../../lib/skills/sample.ts");
  const { readFileSync } = await import("node:fs");
  const d = sampleData("de300000-0000-4000-a000-000000000001", "Demo");
  for (const f of FEEDS) {
    const rows = toExport(f, d[f.id] ?? []) as Record<string, string>[];
    const got = detectAny(Object.keys(rows[0]), rows.slice(0, 50));
    assert.ok(got?.type === "feed" && got.feed.id === f.id, `${f.id} recognised as ${got?.type === "feed" ? got.feed.id : got?.type === "import" ? got.kind : "nothing"}`);
  }
  const head = (file: string) => readFileSync(new URL(`../../docs/samples/${file}`, import.meta.url), "utf8").split(/\r?\n/)[0].split(",").map((x) => x.replace(/^"|"$/g, ""));
  for (const [file, kind] of [["sample-tiktok-ads-spend.csv", "ad_spend"], ["sample-tiktok-shop-orders.csv", "shop_orders"], ["sample-shopify-products.csv", "products"], ["sample-tiktok-shop-videos.csv", "shop_videos"]] as const) {
    const got = detectAny(head(file));
    assert.ok(got?.type === "import" && got.kind === kind, `${file} → ${kind}`);
  }
  console.log("detectAny ok");
}
