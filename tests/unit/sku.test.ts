import assert from "node:assert/strict";
import { guessSkuColumns, matchSkuProduct, normalizeAmazon, normalizeShopify, validSkuSales } from "../../lib/sku/imports.ts";
import { pilot, rankSkus, type RankProduct, type RankSales } from "../../lib/sku/rank.ts";

// Amazon Business Report (Detail Page Sales and Traffic by Child Item)
const amzHeaders = ["(Parent) ASIN", "(Child) ASIN", "Title", "SKU", "Sessions - Total", "Units Ordered", "Ordered Product Sales"];
const am = guessSkuColumns(amzHeaders, "amazon");
assert.equal(am.asin, "(Child) ASIN");
assert.equal(am.units, "Units Ordered");
const a = normalizeAmazon([
  { "(Parent) ASIN": "B0PARENT01", "(Child) ASIN": "B0DEWSERUM", Title: "Dew Drop Serum 30ml", SKU: "DEW-30", "Sessions - Total": "1,200", "Units Ordered": "300", "Ordered Product Sales": "$8,400.00" },
  { "(Parent) ASIN": "B0PARENT01", "(Child) ASIN": "B0CLOUDCRM", Title: "Cloud Cream", SKU: "", "Sessions - Total": "500", "Units Ordered": "40", "Ordered Product Sales": "$1,380.00" },
  { "(Parent) ASIN": "", "(Child) ASIN": "", Title: "Total", SKU: "", "Sessions - Total": "", "Units Ordered": "340", "Ordered Product Sales": "$9,780.00" },
  { "(Parent) ASIN": "", "(Child) ASIN": "BAD", Title: "Broken", SKU: "", "Sessions - Total": "", "Units Ordered": "lots", "Ordered Product Sales": "$1" },
], am, { start: "2026-09-01", end: "2026-09-30" });
assert.equal(a.rows.length, 2);
assert.equal(a.skipped.length, 1);
assert.equal(a.rows[0].asin, "B0DEWSERUM");
assert.equal(a.rows[0].sales, 8400);
assert.equal(a.rows[0].sessions, 1200);
assert.equal(normalizeAmazon([], am, { start: "", end: "" }).skipped[0].reason, "Pick the report's start and end dates.");

// Shopify orders export: shopper columns are never read; cancelled orders left out; refunded units counted as returns.
const sh = guessSkuColumns(["Name", "Email", "Financial Status", "Created at", "Lineitem quantity", "Lineitem name", "Lineitem price", "Lineitem sku", "Cancelled at", "Billing Address1"], "dtc");
assert.equal(sh.name, "Lineitem name");
assert.ok(!Object.values(sh).includes("Email") && !Object.values(sh).includes("Billing Address1"));
const s = normalizeShopify([
  { "Created at": "2026-09-03 10:00:00 -0400", "Lineitem name": "Dew Drop Serum - 30ml", "Lineitem sku": "DEW-30", "Lineitem quantity": "2", "Lineitem price": "28.00", "Financial Status": "paid", "Cancelled at": "" },
  { "Created at": "2026-09-20 10:00:00 -0400", "Lineitem name": "Dew Drop Serum - 30ml", "Lineitem sku": "DEW-30", "Lineitem quantity": "1", "Lineitem price": "28.00", "Financial Status": "refunded", "Cancelled at": "" },
  { "Created at": "2026-10-02 10:00:00 -0400", "Lineitem name": "Dew Drop Serum - 30ml", "Lineitem sku": "DEW-30", "Lineitem quantity": "1", "Lineitem price": "28.00", "Financial Status": "paid", "Cancelled at": "" },
  { "Created at": "2026-10-02 10:00:00 -0400", "Lineitem name": "Cloud Cream", "Lineitem sku": "", "Lineitem quantity": "5", "Lineitem price": "34.50", "Financial Status": "paid", "Cancelled at": "2026-10-03" },
  { "Created at": "2026-10-02 10:00:00 -0400", "Lineitem name": "", "Lineitem sku": "", "Lineitem quantity": "", "Lineitem price": "", "Financial Status": "", "Cancelled at": "" },
], sh);
assert.equal(s.rows.length, 2, "one row per SKU per month; cancelled and blank rows left out");
const sept = s.rows.find((r) => r.period_start === "2026-09-01")!;
assert.equal(sept.units, 3);
assert.equal(sept.returns, 1);
assert.equal(sept.period_end, "2026-09-30");
assert.equal(sept.sales, 84);
assert.equal(validSkuSales([...a.rows, ...s.rows, { channel: "tiktok", product_name: "x" }]).length, 4);

const products = [{ id: "p1", name: "Dew Drop Serum", sku: null }, { id: "p2", name: "Cloud Cream", sku: "CLOUD-50" }];
assert.equal(matchSkuProduct({ sku: "cloud-50", product_name: "Something else" }, products), "p2", "SKU match wins");
assert.equal(matchSkuProduct({ sku: null, product_name: "Dew Drop Serum 30ml" }, products), "p1");
assert.equal(matchSkuProduct({ sku: null, product_name: "Mystery Mask" }, products), null);

// Ranking: a strong seller with margin and claims beats a slow, low-margin one; reasons explain why.
const rp: RankProduct[] = [
  { id: "p1", name: "Dew Drop Serum", price_cents: 2800, unit_cost_cents: 600, verified_claims: 3, facts_percent: 100 },
  { id: "p2", name: "Cloud Cream", price_cents: 3450, unit_cost_cents: 2600, verified_claims: 0, facts_percent: 50 },
  { id: "p3", name: "New Mask", price_cents: 2200, unit_cost_cents: null, verified_claims: 1, facts_percent: 83 },
];
const rs: RankSales[] = [
  { product_id: "p1", channel: "amazon", period_start: "2026-09-01", period_end: "2026-09-30", units: 300, sales: 8400, returns: null, upload_rank: 0 },
  { product_id: "p1", channel: "amazon", period_start: "2026-08-01", period_end: "2026-08-31", units: 200, sales: 5600, returns: null, upload_rank: 1 },
  { product_id: "p2", channel: "amazon", period_start: "2026-09-01", period_end: "2026-09-30", units: 40, sales: 1380, returns: null, upload_rank: 0 },
  { product_id: "p2", channel: "dtc", period_start: "2026-09-01", period_end: "2026-09-30", units: 10, sales: 345, returns: 2, upload_rank: 0 },
];
const r = rankSkus(rp, rs, null);
assert.deepEqual(r.map((x) => x.product_id), ["p1", "p2", "p3"]);
assert.equal(r[0].monthly_units, 300);
assert.equal(r[0].trend, 0.55, "per-30-day rates: August has 31 days");
assert.ok(r[0].reasons.some((x) => x.includes("margin after TikTok Shop fees")));
assert.ok(r[0].reasons.some((x) => x.includes("Growing")));
assert.deepEqual(r[1].channels.sort(), ["amazon", "dtc"]);
assert.ok(r[1].blockers.some((x) => x.includes("Verify at least one claim")));
assert.ok(r[1].blockers.some((x) => x.includes("High return rate")), "20% returns on the website");
assert.ok(r[2].blockers.some((x) => x.includes("unit cost")));
assert.ok(r.every((x) => x.score >= 0 && x.score <= 100));
assert.deepEqual(pilot(r).map((x) => x.product_id), ["p1", "p2", "p3"], "fills up with non-selling SKUs when fewer than 3 sell");
assert.deepEqual(pilot(r, 1).map((x) => x.product_id), ["p1"]);
// Test-kit files round-trip through the real readers.
import Papa from "papaparse";
import { amazonSalesCsv, shopifyOrdersCsv } from "../../lib/testkit/kit.ts";
const kp = [{ name: "Dew Drop Serum", price_cents: 2800 }, { name: "Cloud Cream", price_cents: 3450 }];
const pa = Papa.parse<Record<string, string>>(amazonSalesCsv(kp, 7), { header: true, skipEmptyLines: true });
const ka = normalizeAmazon(pa.data, guessSkuColumns(pa.meta.fields ?? [], "amazon"), { start: "2026-09-01", end: "2026-09-30" });
assert.equal(ka.skipped.length, 0);
assert.equal(ka.rows.length, 2);
const ps = Papa.parse<Record<string, string>>(shopifyOrdersCsv(kp, 90, 7, Date.parse("2026-10-22T12:00:00Z")), { header: true, skipEmptyLines: true });
const ks = normalizeShopify(ps.data, guessSkuColumns(ps.meta.fields ?? [], "dtc"));
assert.equal(ks.skipped.length, 0);
assert.ok(ks.rows.length >= 6, "two products × at least three months");
console.log("ALL SKU PRIORITY TESTS PASSED");
