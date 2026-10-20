import assert from "node:assert/strict";
import { buildReplyPrompt, ReplySchema, triage, type AiReply } from "../../lib/creators/inbox.ts";

const terms = { commission_pct: 15, max_commission_pct: 20, flat_fee_usd: null, max_flat_fee_usd: 100 };
const ai = (o: Partial<AiReply> = {}): AiReply => ({ intent: "interested", summary: "x", asked_commission_pct: null, asked_fee_usd: null, shared_preference: null, suggested_reply: "Amazing! We'll send you one this week, with 15% commission on sales.", ...o });
const ctx = { terms, claims: [], banned: [] };

let t = triage("Yes I'd love to!", ai(), ctx);
assert.deepEqual([t.intent, t.needsHuman, t.guardStatus], ["interested", false, "ok"]);

// Opt-out words always win, whatever the AI said.
t = triage("Please stop messaging me, thanks", ai({ intent: "declined" }), ctx);
assert.equal(t.intent, "opt_out");

// Asking above the limit goes to a person; within the limit doesn't.
t = triage("I'd need 25%", ai({ intent: "different_terms", asked_commission_pct: 25 }), ctx);
assert.ok(t.needsHuman && t.overLimit && t.humanReason!.includes("25%"));
t = triage("Could you do 18%?", ai({ intent: "different_terms", asked_commission_pct: 18, suggested_reply: "We can do 18% commission on this one. Shall we send a sample?" }), ctx);
assert.ok(!t.needsHuman);
assert.equal(t.guardStatus, "flagged"); // 18% isn't the standard offer: a person checks it
// A suggested reply that offers more than allowed is blocked.
t = triage("Could you do 30%?", ai({ intent: "different_terms", asked_commission_pct: 30, suggested_reply: "Sure, 30% commission works!" }), ctx);
assert.equal(t.guardStatus, "blocked");
assert.ok(t.needsHuman);
// Fee asks above the highest fee go to a person.
assert.ok(triage("I charge $300", ai({ intent: "different_terms", asked_fee_usd: 300, suggested_reply: "Let me check with the team and come back to you." }), ctx).needsHuman);
// Medical wording in a suggested reply is blocked.
assert.equal(triage("does it help acne?", ai({ intent: "wants_details", suggested_reply: "Yes, it cures acne in a week, 15% commission." }), ctx).guardStatus, "blocked");
assert.ok(triage("you're terrible", ai({ intent: "needs_human" }), ctx).needsHuman);

const p = buildReplyPrompt({ brand: { name: "Dew", tone: null }, product: { name: "Lip Dew", claims: [] }, terms, sampleNote: null, history: [{ who: "brand", text: "Hi", at: "2026-10-01" }], reply: "Yes!", creator: { handle: "maya", preferences: null } });
assert.ok(p.includes("most: 20%") && p.includes("<their_reply>"));
assert.ok(ReplySchema.safeParse(ai()).success);
console.log("ALL INBOX TESTS PASSED");
