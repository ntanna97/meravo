import assert from "node:assert/strict";
import { attention, funnel, headline, nextAction } from "../../lib/creators/crm.ts";
import type { Stage } from "../../lib/creators/match.ts";

const ev = (c: string, p: string, stage: Stage, created_at: string) => ({ creator_id: c, product_id: p, stage, created_at });
const events = [
  ev("a", "p", "invited", "2026-10-01"), ev("a", "p", "replied", "2026-10-02"), ev("a", "p", "accepted", "2026-10-03"),
  ev("a", "p", "sample_sent", "2026-10-04"), ev("a", "p", "sample_delivered", "2026-10-08"), ev("a", "p", "posted", "2026-10-15"),
  ev("b", "p", "invited", "2026-10-01"), ev("b", "p", "replied", "2026-10-03"),
  ev("c", "p", "invited", "2026-10-01"), ev("c", "p", "declined", "2026-10-05"),
  ev("d", "p", "accepted", "2026-10-02"), ev("d", "p", "sample_sent", "2026-10-03"),
  ev("a", "q", "invited", "2026-10-10"),
];
assert.deepEqual(funnel(events), { contacted: 5, replied: 3, accepted: 2, delivered: 1, published: 1 });
assert.deepEqual(headline(events), { contacted: 4, delivered: 1, posted: 1 });

const items = attention({
  now: "2026-10-20T12:00:00Z", events, approved: new Set(["e|p"]), posts: new Set(), checks: new Map(), doNotContact: new Set(),
});
const k = Object.fromEntries(items.map((i) => [i.key, i.count]));
assert.deepEqual(k, { reply: 1, send: 1, delivery: 1, link: 1 });
assert.equal(items[0].key, "reply");
// Do-not-contact creators never show up.
assert.ok(!attention({ now: "2026-10-20", events, approved: new Set(["e|p"]), posts: new Set(), checks: new Map(), doNotContact: new Set(["e", "b"]) }).some((i) => i.key === "send" || i.key === "reply"));
// A failed post check goes first.
const fx = attention({ now: "2026-10-20", events, approved: new Set(), posts: new Set(["a|p"]), checks: new Map([["a|p", "take_down"]]), doNotContact: new Set() });
assert.equal(fx[0].key, "fix");

const base = { doNotContact: false, stage: null, stageAt: null, now: "2026-10-20", hasApproval: false, hasPost: false, check: null, inCampaign: false } as const;
assert.equal(nextAction(base).title, "Add to a campaign");
assert.equal(nextAction({ ...base, inCampaign: true }).title, "Approve a message");
assert.equal(nextAction({ ...base, doNotContact: true, stage: "replied" }).title, "Don't contact");
assert.equal(nextAction({ ...base, stage: "invited", stageAt: "2026-10-01" }).title, "Consider one follow-up");
assert.equal(nextAction({ ...base, stage: "posted", hasPost: true, check: "fix" }).title, "Ask them to fix the video");
const withSamples = attention({ now: "2026-10-20", events, approved: new Set(), posts: new Set(), checks: new Map(), doNotContact: new Set(),
  samples: [{ creator_id: "d", product_id: "p", status: "processing" }, { creator_id: "x", product_id: "p", status: "awaiting_approval" }, { creator_id: "y", product_id: "p", status: "delayed" }] });
const ks = Object.fromEntries(withSamples.map((i) => [i.key, i.count]));
assert.equal(ks.ship, 1);
assert.equal(ks.approve, 1);
assert.equal(ks.problem, 1);
assert.equal(ks.delivery, undefined); // d's sample is tracked by its sample record now
assert.equal(withSamples[0].key, "problem");
console.log("ALL CRM TESTS PASSED");
