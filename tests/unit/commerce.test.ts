import assert from "node:assert/strict";
import {
  dayOf, economics, guessColumns, matchProduct, normalizeAds, normalizeOrders, statusOf, validAdDays, validOrderLines,
} from "../../lib/commerce/imports.ts";

// ---- Orders ---------------------------------------------------------------------------------
const headers = ["Order ID", "Order Status", "Seller SKU", "Product Name", "Quantity", "SKU Subtotal Before Discount", "SKU Seller Discount",
  "SKU Subtotal After Discount", "Order Refund Amount", "Created Time", "Buyer Username", "Recipient", "Phone #", "Detail Address"];
const map = guessColumns(headers, "shop_orders");
assert.equal(map.order_id, "Order ID");
assert.equal(map.created, "Created Time");
assert.equal(map.gross, "SKU Subtotal Before Discount");
assert.equal(map.seller_discount, "SKU Seller Discount");
assert.equal(map.net, "SKU Subtotal After Discount");
assert.equal(map.refund, "Order Refund Amount");
assert.ok(!Object.values(map).some((h) => ["Buyer Username", "Recipient", "Phone #", "Detail Address"].includes(h ?? "")), "never maps personal columns");

const row = (id: string, status: string, name: string, qty: string, gross: string, disc: string, refund: string, created: string) => ({
  "Order ID": id, "Order Status": status, "Seller SKU": "DEW-30", "Product Name": name, Quantity: qty,
  "SKU Subtotal Before Discount": gross, "SKU Seller Discount": disc, "SKU Subtotal After Discount": "1", "Order Refund Amount": refund,
  "Created Time": created, "Buyer Username": "jane", Recipient: "Jane Doe", "Phone #": "555", "Detail Address": "1 Main St",
});
const o = normalizeOrders([
  row("'5770001", "Completed", "Dew Drop Hydrating Serum 30ml", "2", "$56.00", "$6.00", "0", "10/19/2026 8:12:33 PM"),
  row("5770001", "Completed", "Cloud Barrier Cream", "1", "34.50", "", "$10.00", "10/19/2026 8:12:33 PM"),
  row("5770002", "Cancelled", "Dew Drop Hydrating Serum 30ml", "1", "28", "0", "28", "2026-10-20T01:00:00Z"),
  row("", "Completed", "x", "1", "1", "0", "0", "2026-10-20"),
], map);
assert.equal(o.lines.length, 3);
assert.deepEqual(o.lines.map((l) => [l.order_ref, l.line_no, l.net_sales, l.refund, l.status, l.order_date]), [
  ["5770001", 1, 50, 0, "completed", "2026-10-19"],
  ["5770001", 2, 34.5, 0, "completed", "2026-10-19"], // order-level refund only counted once, on the first line
  ["5770002", 1, 28, 28, "cancelled", "2026-10-20"],
]);
assert.equal(o.skipped.length, 1);
assert.ok(!JSON.stringify(o.lines).includes("Jane"), "no personal data in cleaned rows");
assert.equal(validOrderLines(o.lines).length, 3);
assert.equal(validOrderLines([{ ...o.lines[0], quantity: 1.5 }, { ...o.lines[0], status: "weird" }]).length, 0);

assert.equal(statusOf("Awaiting shipment"), "completed");
assert.equal(statusOf("Unpaid"), "open");
assert.equal(statusOf("Return/Refund"), "refunded");
assert.equal(dayOf("10/19/2026 8:12:33 PM"), "2026-10-19");

// ---- Ads ----------------------------------------------------------------------------------
const am = guessColumns(["Campaign name", "By Day", "Cost", "Impressions", "Clicks (destination)", "Purchases", "Gross revenue"], "ad_spend");
assert.equal(am.campaign, "Campaign name");
assert.equal(am.spend, "Cost");
const a = normalizeAds([
  { "Campaign name": "Prospecting", "By Day": "2026-10-19", Cost: "$40.00", Impressions: "5,000", "Clicks (destination)": "50", Purchases: "2", "Gross revenue": "$56" },
  { "Campaign name": "Prospecting", "By Day": "2026-10-19", Cost: "10", Impressions: "1000", "Clicks (destination)": "10", Purchases: "", "Gross revenue": "" },
  { "Campaign name": "Total", "By Day": "", Cost: "50", Impressions: "", "Clicks (destination)": "", Purchases: "", "Gross revenue": "" },
], am);
assert.deepEqual(a.days, [{ day: "2026-10-19", campaign: "Prospecting", spend: 50, impressions: 6000, clicks: 60, conversions: 2, gmv: 56 }]);
assert.equal(validAdDays(a.days).length, 1);

// ---- Matching and the money maths ----------------------------------------------------------
const products = [{ id: "p1", name: "Dew Drop Hydrating Serum" }, { id: "p2", name: "Serum" }, { id: "p3", name: "Cloud Barrier Cream" }];
assert.equal(matchProduct("Dew Drop Hydrating Serum 30ml", products), "p1"); // longest match wins
assert.equal(matchProduct("Mystery balm", products), null);

const e = economics(
  [{ day: "2026-10-19", orders: 1, units: 3, net_sales: 84.5, refunds: 0, cogs: 20, cogs_missing_units: 1, ad_spend: 50, ad_gmv: 56 }],
  8,
);
assert.equal(e.fees, 6.76);
assert.equal(e.contribution, 7.74); // 84.50 - 0 - 6.76 - 20 - 50
assert.ok(Math.abs((e.roas as number) - 1.69) < 1e-9);
assert.ok(Math.abs((e.ad_roas as number) - 1.12) < 1e-9);
assert.equal(e.cogs_missing_units, 1);
assert.equal(economics([], null).roas, null);

console.log("ALL COMMERCE TESTS PASSED");
