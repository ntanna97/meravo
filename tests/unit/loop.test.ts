import assert from "node:assert/strict";
import { weeklyLoop, BEATS } from "../../lib/loop.ts";

assert.equal(BEATS.length, 4);
assert.deepEqual(weeklyLoop({ orgId: "o", today: "2026-11-09", ideas: [], creators: [], sales: [], tests: [] }), []);

const rows = weeklyLoop({
  orgId: "o",
  today: "2026-11-09",
  ideas: [
    { id: "i1", product_id: "p1", product: "Dew Serum", created_at: "2026-11-08", decision: null, guard: "ok" },
    { id: "i2", product_id: "p1", product: "Dew Serum", created_at: "2026-10-01", decision: "approve", guard: "ok" },
    { id: "i3", product_id: "p2", product: "SPF Stick", created_at: "2026-11-07", decision: "approve", guard: "ok" },
    { id: "i4", product_id: "p3", product: "Lip Oil", created_at: "2026-11-08", decision: null, guard: "blocked" },
  ],
  creators: [
    { product_id: "p1", product: "Dew Serum", stage: "posted" },
    { product_id: "p1", product: "Dew Serum", stage: "invited" },
    { product_id: "p2", product: "SPF Stick", stage: "found" },
  ],
  sales: [
    { product_id: "p1", product_name: "Dew Serum", units: 1204 },
    { product_id: null, product_name: "Unknown", units: 9 },
  ],
  tests: [{ id: "t1", code: "MRV-AAAAAA", hypothesis_id: "i2", status: "completed", latestVerdict: "b_wins" }],
});
assert.equal(rows.length, 2, "blocked-only and unmatched products are left out");
const [p1, p2] = rows;
assert.equal(p1.product, "Dew Serum");
assert.deepEqual(p1.cells.brief, { text: "1 waiting for you", tone: "warn", href: "/app/o/products/p1#ideas" });
assert.deepEqual(p1.cells.creators, { text: "1 posted", tone: "good" });
assert.equal(p1.cells.sales?.text, "1,204 units");
assert.equal(p1.cells.test?.text, "New idea won");
assert.equal(p1.at, 3);
assert.equal(p2.product, "SPF Stick");
assert.equal(p2.cells.brief?.text, "1 approved");
assert.equal(p2.cells.creators, null, "a creator only found, never invited, isn't in the loop yet");
assert.equal(p2.at, 0);
console.log("loop: ok");
