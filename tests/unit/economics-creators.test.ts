import assert from "node:assert/strict";
import { creatorResult, portfolio, type CreatorInput } from "../../lib/creators/economics.ts";

const base: CreatorInput = {
  handle: "maya", videos: [], samples: [], payments: [], commissionPct: 20, shopFeePct: 8, unitCostCents: new Map([["p", 400]]),
  contacted: true, replied: true, accepted: true, posted: true, posts: 2, typicalPer1k: 5, incrementalityTested: false,
};

// Strong seller: keep.
let r = creatorResult({ ...base, videos: [{ views: 100_000, gmv: 2000, orders: 100, product_id: "p" }], samples: [{ product_cost: 8, shipping_cost: 5 }], payments: [{ kind: "flat_fee", amount: 100 }] });
assert.equal(r.costs.commission, 400); // 20% estimate
assert.ok(r.costs.commissionEstimated);
assert.equal(r.costs.total, 513);
assert.equal(r.contribution.productCost, 400); // 100 orders × $4
assert.equal(r.contribution.shopFees, 160);
assert.equal(r.contribution.value, 2000 - 160 - 400 - 513);
assert.equal(r.recommendation.action, "keep");
assert.equal(r.sales.vsTypical, 4); // $20 per 1k vs $5
assert.equal(r.incrementality, "untested");

// Recorded commission replaces the estimate.
r = creatorResult({ ...base, videos: [{ views: 100_000, gmv: 2000, orders: 100, product_id: "p" }], payments: [{ kind: "commission", amount: 300 }] });
assert.equal(r.costs.commission, 300);
assert.ok(!r.costs.commissionEstimated);

// Sells but terms eat it: renegotiate.
r = creatorResult({ ...base, commissionPct: 30, videos: [{ views: 50_000, gmv: 400, orders: 20, product_id: "p" }], payments: [{ kind: "flat_fee", amount: 300 }] });
assert.equal(r.recommendation.action, "renegotiate");

// Posts, real views, no sales: stop.
r = creatorResult({ ...base, videos: [{ views: 30_000, gmv: 0, orders: 0, product_id: "p" }], samples: [{ product_cost: 8, shipping_cost: 5 }] });
assert.equal(r.recommendation.action, "stop");

// Too few views; not posted yet; unknown unit cost.
assert.equal(creatorResult({ ...base, videos: [{ views: 900, gmv: 10, orders: 1, product_id: "p" }] }).recommendation.action, "too_early");
assert.equal(creatorResult({ ...base, posted: false, posts: 0 }).recommendation.action, "wait");
const unk = creatorResult({ ...base, unitCostCents: new Map(), videos: [{ views: 50_000, gmv: 500, orders: 25, product_id: "p" }] });
assert.equal(unk.contribution.value, null);
assert.ok(unk.contribution.missingUnitCost);

const p = portfolio([
  creatorResult({ ...base, videos: [{ views: 100_000, gmv: 2000, orders: 100, product_id: "p" }] }),
  creatorResult({ ...base, posted: false, posts: 0, samples: [{ product_cost: 10, shipping_cost: 0 }] }),
]);
assert.equal(p.activated, 1);
assert.equal(p.profitableActivated, 1);
assert.equal(p.costPerPublisher, 410);
console.log("ALL CREATOR ECONOMICS TESTS PASSED");
