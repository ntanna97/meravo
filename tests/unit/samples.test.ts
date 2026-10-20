import assert from "node:assert/strict";
import { canMove, capCheck, isOpen, parseBulk, TRANSITIONS, SAMPLE_STATUSES } from "../../lib/creators/samples.ts";

assert.ok(canMove("awaiting_approval", "approved"));
assert.ok(!canMove("awaiting_approval", "shipped")); // can't ship before approval and an order
assert.ok(!canMove("delivered", "shipped"));
assert.ok(canMove("shipped", "delivered") && canMove("delayed", "delivered"));
assert.ok(!isOpen("delivered") && isOpen("delayed"));
for (const [from, tos] of Object.entries(TRANSITIONS)) for (const to of tos) assert.ok(to in SAMPLE_STATUSES, `${from}->${to}`);

assert.equal(capCheck({ cap: 3, budget: null, committedCount: 2, committedCost: 0, thisCost: 10 }), null);
assert.match(capCheck({ cap: 3, budget: null, committedCount: 3, committedCost: 0, thisCost: 10 })!, /cap of 3/);
assert.match(capCheck({ cap: null, budget: 100, committedCount: 5, committedCost: 95, thisCost: 10 })!, /over the campaign's \$100.00 budget/);
assert.equal(capCheck({ cap: null, budget: 100, committedCount: 5, committedCost: 90, thisCost: 10 }), null);

const b = parseBulk("Order ID,Status\n#57712,In transit\n57713\tDelivered\t left at door\n57714,teleported\nbad id!,shipped");
assert.deepEqual(b.rows, [
  { order_id: "57712", status: "shipped", note: null },
  { order_id: "57713", status: "delivered", note: "left at door" },
]);
assert.equal(b.errors.length, 2);
assert.equal(parseBulk("57715,AWAITING_SHIPMENT").rows[0].status, "processing");
console.log("ALL SAMPLE TESTS PASSED");
