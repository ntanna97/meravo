import assert from "node:assert/strict";
import { pilotListings, STUCK_MS, toWrite, type DraftState } from "../../lib/sku/pilot-listings.ts";

const now = Date.parse("2026-10-26T17:00:00Z");
const at = (minsAgo: number) => new Date(now - minsAgo * 60_000).toISOString();
const d = (product_id: string, status: string, extra: Partial<DraftState> = {}): DraftState => ({ product_id, id: `${product_id}-${status}`, status, guard_status: null, approved: false, created_at: at(5), ...extra });

// Newest first, as the loader returns them.
const drafts: DraftState[] = [
  d("p2", "running"),
  d("p3", "completed", { guard_status: "ok" }),
  d("p4", "completed", { guard_status: "blocked" }),
  d("p5", "failed"),
  d("p6", "blocked"),
  d("p7", "completed", { guard_status: "ok" }), d("p7", "completed", { id: "old", approved: true, guard_status: "ok" }),
  d("p8", "pending", { created_at: at(STUCK_MS / 60_000 + 5) }),
];
const l = pilotListings(["p1", "p2", "p3", "p4", "p5", "p6", "p7", "p8"], drafts, now);
assert.deepEqual(l.map((x) => x.state), ["none", "writing", "ready", "blocked_by_check", "failed", "paused", "approved", "failed"]);
assert.deepEqual(toWrite(l), ["p1", "p5", "p6", "p8"], "write only where there's nothing usable: none, failed, budget-paused, stuck");
assert.equal(l[6].draft_id, "old", "an approved listing counts even when a newer draft exists");
assert.equal(pilotListings([], drafts, now).length, 0);
console.log("ALL PILOT LISTING TESTS PASSED");
