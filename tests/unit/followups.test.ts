import assert from "node:assert/strict";
import { buildFollowUpPrompt, FollowUpSchema, suggestFollowUp, type Facts } from "../../lib/creators/followups.ts";

const base: Facts = { now: "2026-10-20T12:00:00Z", creator_id: "c", product_id: "p", doNotContact: false, messages: [], events: [], sampleEvents: [], salesRatio: null, drafted: new Set() };
const inv = { ...base, events: [{ stage: "invited", created_at: "2026-10-10T12:00:00Z" }], messages: [{ direction: "out" as const, kind: "invitation", sent_at: "2026-10-10T12:00:00Z" }] };

// No reply after 5+ days: one nudge.
assert.equal(suggestFollowUp(inv)?.kind, "no_reply");
// Too early: nothing.
assert.equal(suggestFollowUp({ ...inv, now: "2026-10-12T12:00:00Z" }), null);
// Already nudged once: nothing more.
assert.equal(suggestFollowUp({ ...inv, messages: [...inv.messages, { direction: "out", kind: "follow_up", sent_at: "2026-10-16T12:00:00Z" }] }), null);
// They replied: nothing (the inbox handles it).
assert.equal(suggestFollowUp({ ...inv, messages: [...inv.messages, { direction: "in", kind: "reply", sent_at: "2026-10-11T12:00:00Z" }] }), null);
// Do-not-contact and declined: never.
assert.equal(suggestFollowUp({ ...inv, doNotContact: true }), null);
assert.equal(suggestFollowUp({ ...inv, events: [...inv.events, { stage: "declined", created_at: "2026-10-11" }] }), null);
// Same event drafted already: nothing.
assert.equal(suggestFollowUp({ ...inv, drafted: new Set(["no_reply:2026-10-10T12:00:00Z"]) }), null);

// Samples: approved, delayed, delivered, then a no-pressure check-in much later.
const acc = { ...base, events: [{ stage: "accepted", created_at: "2026-10-01T00:00:00Z" }] };
assert.equal(suggestFollowUp({ ...acc, sampleEvents: [{ status: "approved", created_at: "2026-10-18T00:00:00Z", sample_id: "s" }] })?.kind, "sample_approved");
assert.equal(suggestFollowUp({ ...acc, sampleEvents: [{ status: "shipped", created_at: "2026-10-15", sample_id: "s" }, { status: "delayed", created_at: "2026-10-18T00:00:00Z", sample_id: "s" }] })?.kind, "sample_delayed");
const del = { ...acc, sampleEvents: [{ status: "delivered", created_at: "2026-10-19T00:00:00Z", sample_id: "s" }] };
assert.equal(suggestFollowUp(del)?.kind, "delivered");
const afterCheckin = { ...del, messages: [{ direction: "out" as const, kind: "follow_up", sent_at: "2026-10-19T10:00:00Z" }] };
assert.equal(suggestFollowUp(afterCheckin), null); // check-in sent, too soon for more
assert.equal(suggestFollowUp({ ...afterCheckin, now: "2026-11-15T00:00:00Z" })?.kind, "not_posted");
// Posted: thank you; strong sales: renew first.
const posted = { ...acc, events: [...acc.events, { stage: "posted", created_at: "2026-10-19T00:00:00Z" }] };
assert.equal(suggestFollowUp(posted)?.kind, "posted");
assert.equal(suggestFollowUp({ ...posted, salesRatio: 2.1 })?.kind, "strong_sales");
assert.equal(suggestFollowUp({ ...posted, salesRatio: 1.1 })?.kind, "posted");

const p = buildFollowUpPrompt({ kind: "delivered", why: "Delivered.", brand: { name: "Dew", tone: null }, product: { name: "Lip Dew", claims: [] }, guide: null, terms: "15% commission", creator: { handle: "maya", preferences: null }, history: [] });
assert.ok(p.includes("Package delivered") && p.includes("don't give usage tips"));
assert.ok(FollowUpSchema.safeParse({ message: "Hey Maya! Your package arrived, hope you love it." }).success);
console.log("ALL FOLLOW-UP TESTS PASSED");
