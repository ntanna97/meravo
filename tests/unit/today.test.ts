import assert from "node:assert/strict";
import { buildFeed, type Facts } from "../../lib/today.ts";

const empty: Facts = {
  orgId: "org", today: "2026-11-20", ideas: [], tests: [], creators: [], reviewQueue: null, missingCostProducts: [],
  unmatchedSalesNames: 0, feeMissingWithOrders: false, unverifiedClaims: [], failures: [],
};
assert.deepEqual(buildFeed(empty), []);

const f: Facts = {
  ...empty,
  ideas: [
    { id: "i1", product_id: "p1", product: "Dew Serum", title: "Texture demo", guard: "flagged", created_at: "2026-11-01", decision: null, hasTest: false, hasShortlist: false },
    { id: "i2", product_id: "p1", product: "Dew Serum", title: "Cures acne", guard: "blocked", created_at: "2026-11-01", decision: null, hasTest: false, hasShortlist: false },
    { id: "i3", product_id: "p1", product: "Dew Serum", title: "GRWM", guard: "ok", created_at: "2026-11-01", decision: "approve", hasTest: false, hasShortlist: false },
    { id: "i4", product_id: "p1", product: "Dew Serum", title: "POV", guard: "ok", created_at: "2026-11-01", decision: "approve", hasTest: true, hasShortlist: false },
  ],
  tests: [
    { id: "t1", code: "MRV-AAAAAA", title: "A", status: "draft", start_date: null, days: 10, uploads: 0, latestVerdict: null, latestReadoutId: null, decidedReadoutIds: [], created_at: "2026-11-02" },
    { id: "t2", code: "MRV-BBBBBB", title: "B", status: "approved", start_date: "2026-11-25", days: 10, uploads: 0, latestVerdict: null, latestReadoutId: null, decidedReadoutIds: [], created_at: "2026-11-02" },
    { id: "t3", code: "MRV-CCCCCC", title: "C", status: "approved", start_date: "2026-11-15", days: 10, uploads: 0, latestVerdict: null, latestReadoutId: null, decidedReadoutIds: [], created_at: "2026-11-02" },
    { id: "t4", code: "MRV-DDDDDD", title: "D", status: "running", start_date: "2026-11-01", days: 7, uploads: 1, latestVerdict: "too_early", latestReadoutId: "r4", decidedReadoutIds: [], created_at: "2026-11-02" },
    { id: "t5", code: "MRV-EEEEEE", title: "E", status: "completed", start_date: "2026-11-01", days: 7, uploads: 1, latestVerdict: "b_wins", latestReadoutId: "r5", decidedReadoutIds: [], created_at: "2026-11-02" },
    { id: "t6", code: "MRV-FFFFFF", title: "F", status: "completed", start_date: "2026-11-01", days: 7, uploads: 1, latestVerdict: "inconclusive", latestReadoutId: "r6", decidedReadoutIds: ["r6"], created_at: "2026-11-02" },
  ],
  creators: [
    { creator_id: "c1", product_id: "p1", handle: "sam", product: "Dew Serum", stage: "reviewed", stage_at: "2026-11-10", hasApproval: true, shortlist_id: "s1" },
    { creator_id: "c2", product_id: "p1", handle: "lee", product: "Dew Serum", stage: "sample_sent", stage_at: "2026-11-01T10:00:00Z", hasApproval: true, shortlist_id: "s1" },
    { creator_id: "c3", product_id: "p1", handle: "kim", product: "Dew Serum", stage: "invited", stage_at: "2026-11-15", hasApproval: true, shortlist_id: "s1" },
  ],
  reviewQueue: 7,
  missingCostProducts: [{ id: "p1", name: "Dew Serum", units: 12 }],
  unmatchedSalesNames: 2,
  feeMissingWithOrders: true,
  unverifiedClaims: [{ product_id: "p1", product: "Dew Serum", count: 1 }],
  failures: [{ what: "An orders upload", error: "No usable rows", href: "/app/org/economics", at: "2026-11-19" }],
};
const feed = buildFeed({
  ...f,
  listings: [
    { draft_id: "d1", product_id: "p1", product: "Dew Serum", status: "completed", guard: "ok", approved: false, created_at: "2026-11-19" },
    { draft_id: "d2", product_id: "p2", product: "Cloud Cream", status: "completed", guard: "ok", approved: true, created_at: "2026-11-19" },
    { draft_id: "d3", product_id: "p3", product: "Lip Balm", status: "completed", guard: "blocked", approved: false, created_at: "2026-11-19" },
  ],
});
const keys = feed.map((i) => i.key);

assert.ok(keys.includes("idea-i1"));
assert.ok(!keys.includes("idea-i2"), "blocked ideas never ask for approval");
assert.ok(keys.includes("idea-next-i3"));
assert.ok(!keys.includes("idea-next-i4"));
assert.ok(keys.includes("test-draft-t1"));
assert.equal(feed.find((i) => i.key === "test-setup-t2")?.priority, 2);
assert.equal(feed.find((i) => i.key === "test-setup-t3")?.priority, 1, "late start is urgent");
assert.ok(keys.includes("test-upload-t4"), "window ended with only interim data");
assert.ok(feed.find((i) => i.key === "test-decide-t5")?.title.includes("the new idea won"));
assert.ok(!keys.some((k) => k.endsWith("t6")), "already decided");
assert.ok(keys.includes("cr-send-c1-p1"));
assert.ok(keys.includes("cr-posted-c2-p1"));
assert.ok(!keys.some((k) => k.includes("c3")));
assert.ok(keys.includes("review") && keys.includes("fee") && keys.includes("cost-p1") && keys.includes("unmatched") && keys.includes("claims-p1"));
assert.ok(feed[0].priority === 1 && feed[0].group === "decide");
assert.equal(feed[feed.length - 1].priority, 3);
// Sorted by priority throughout.
for (let i = 1; i < feed.length; i++) assert.ok(feed[i - 1].priority <= feed[i].priority);

const wk = buildFeed({ ...empty, weekly: { hasProducts: true, briefsThisWeek: false, lastVideoUpload: "2026-10-01T00:00:00Z" }, ideas: [{ id: "b1", product_id: "p1", product: "Dew", title: "Problem hook", guard: "ok", created_at: "2026-11-20", decision: null, hasTest: false, hasShortlist: false, source: "weekly_brief" }] });
assert.ok(wk.some((i) => i.key === "weekly-briefs") && wk.some((i) => i.key === "video-upload"));
assert.ok(wk.find((i) => i.key === "idea-b1")?.href.includes("/briefs?product=p1#brief-b1"));
assert.ok(!buildFeed({ ...empty, weekly: { hasProducts: true, briefsThisWeek: true, lastVideoUpload: "2026-11-19T00:00:00Z" } }).length);
assert.ok(keys.includes("listing-d1") && !keys.includes("listing-d2") && keys.includes("listing-fix-d3"));

console.log("ALL TODAY TESTS PASSED");

const tiktok = { canManage: true, available: true, missing: 4, needsAttention: false };
assert.equal(buildFeed({...empty,tiktok})[0].key,"tiktok-connect");
assert.equal(buildFeed({...empty,tiktok:{...tiktok,needsAttention:true}})[0].key,"tiktok-attention");
assert.equal(buildFeed({...empty,tiktok:{...tiktok,canManage:false}}).length,0);
assert.equal(buildFeed({...empty,tiktok:{...tiktok,available:false}}).length,0);
assert.equal(buildFeed({...empty,tiktok:{...tiktok,missing:0}}).length,0);

// Posted-video checks.
const cr = { creator_id: "c9", product_id: "p1", handle: "glow", product: "Dew", stage: "posted", stage_at: "2026-11-19", hasApproval: true, shortlist_id: "s1" };
assert.ok(buildFeed({ ...empty, creators: [cr] }).some((i) => i.key === "cr-link-c9-p1"));
assert.ok(!buildFeed({ ...empty, creators: [{ ...cr, hasPost: true }] }).length);
const bad = buildFeed({ ...empty, creators: [{ ...cr, hasPost: true, latestCheck: { status: "completed", verdict: "take_down", at: "2026-11-20" } }] });
assert.equal(bad[0].key, "cr-check-c9-p1");
assert.equal(bad[0].priority, 1);
assert.ok(!buildFeed({ ...empty, creators: [{ ...cr, hasPost: true, latestCheck: { status: "completed", verdict: "pass", at: "2026-11-20" } }] }).length);
console.log("ALL POST CHECK FEED TESTS PASSED");
assert.equal(buildFeed({ ...empty, creators: [{ ...cr, stage: "replied" }] })[0].key, "cr-reply-c9-p1");
assert.ok(buildFeed({ ...empty, creators: [{ ...cr, stage: "sample_delivered", stage_at: "2026-10-01" }] }).some((i) => i.key === "cr-checkin-c9-p1"));
console.log("ALL CRM FEED TESTS PASSED");

// Step 42: briefs from breakdowns waiting for a decision.
{
  const feed = buildFeed({ ...empty, referenceBriefs: [{ id: "rb1", title: "Glow test", created_at: "2026-10-20T10:00:00Z" }] });
  const item = feed.find((i) => i.key === "ref-brief-rb1");
  if (!item || item.group !== "decide" || !item.href.endsWith("/briefs/ref/rb1")) throw new Error("reference brief not in the Today feed");
  // Step 49: among ideas waiting for a decision, the one predicted to sell best comes first and says so.
const scored = buildFeed({ ...empty, ideas: [
  { id: "low", product_id: "p1", product: "Dew Serum", title: "Low", guard: "ok", created_at: "2026-11-05", decision: null, hasTest: false, hasShortlist: false, sell: 0.8 },
  { id: "high", product_id: "p1", product: "Dew Serum", title: "High", guard: "ok", created_at: "2026-11-01", decision: null, hasTest: false, hasShortlist: false, sell: 1.6 },
  { id: "none", product_id: "p1", product: "Dew Serum", title: "None", guard: "ok", created_at: "2026-11-06", decision: null, hasTest: false, hasShortlist: false },
] });
assert.deepEqual(scored.map((i) => i.key), ["idea-high", "idea-none", "idea-low"]);
assert.ok(scored[0].detail!.includes("predicted 1.6× average"));
console.log("REFERENCE BRIEF FEED TEST PASSED");
}

// Review fixes (2026-11-08): stale weekly briefs roll up, repeats show once, skill findings appear.
{
  const b = (id: string, title: string, created: string) => ({ id, product_id: "p1", product: "Serum", title, guard: "ok" as const, created_at: created, decision: null, hasTest: false, hasShortlist: false, source: "weekly_brief" });
  const feed = buildFeed({ ...empty, ideas: [
    b("new", "Esthetician explainer", "2026-11-18T09:00:00Z"),
    b("old-dup", "Esthetician explainer", "2026-11-11T09:00:00Z"),
    b("stale1", "Haul style", "2026-10-30T09:00:00Z"),
    b("stale2", "Diary", "2026-10-20T09:00:00Z"),
  ], skillFindings: [
    { slug: "wasted-spend-finder", skill: "Wasted spend finder", title: "Add \"reddit\" as a negative keyword", impact: "$480 a month", severity: "high", value: 480 },
    { slug: "pacing-monitor", skill: "Pacing monitor", title: "Raise the daily budget", severity: "medium" },
  ] });
  const keys = feed.map((i) => i.key);
  assert.ok(keys.includes("idea-new") && !keys.includes("idea-old-dup"), "same brief title shows once (the newest)");
  assert.ok(!keys.includes("idea-stale1") && !keys.includes("idea-stale2"), "briefs over two weeks old aren't urgent");
  const roll = feed.find((i) => i.key === "stale-briefs")!;
  assert.equal(roll.title, "2 older briefs never got a decision");
  assert.equal(roll.group, "improve");
  assert.ok(feed.find((i) => i.key === "idea-new")!.detail!.includes("brief from this week"));
  const sk = feed.find((i) => i.key === "skill-wasted-spend-finder")!;
  assert.deepEqual([sk.group, sk.priority], ["fix", 2]);
  assert.ok(sk.detail!.includes("$480 a month") && sk.href.endsWith("/skills/wasted-spend-finder"));
  assert.equal(feed.find((i) => i.key === "skill-pacing-monitor")!.group, "improve");
  console.log("REVIEW FIXES FEED TEST PASSED");
}
