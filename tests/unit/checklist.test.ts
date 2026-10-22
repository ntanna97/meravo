import assert from "node:assert/strict";
import { CHECKS, stateOf, summary } from "../../lib/testkit/checklist.ts";

const ideas = CHECKS.find((c) => c.key === "ideas")!;
assert.equal(stateOf(ideas, []).state, "todo");
assert.equal(stateOf(ideas, [{ status: "failed", error: "No AI key", created_at: "2026-10-22T10:00:00Z" }, { status: "completed", completed_at: "2026-10-21T10:00:00Z" }]).state, "pass", "worked once = works");
const f = stateOf(ideas, [{ status: "blocked", error: "Budget used", created_at: "2026-10-22T10:00:00Z" }]);
assert.equal(f.state, "fail");
assert.equal(f.error, "Budget used");
assert.equal(stateOf(ideas, [{ status: "running", created_at: "2026-10-22T10:00:00Z" }]).state, "running");
assert.equal(stateOf(CHECKS.find((c) => c.key === "share")!, [{ created_at: "2026-10-22T10:00:00Z" }]).state, "pass", "any row counts when there is no status");
assert.equal(stateOf(CHECKS.find((c) => c.key === "tracker")!, [{ status: "skipped", error: null }]).error, "Status: skipped");
assert.deepEqual(summary([{ state: "pass", at: null, error: null }, { state: "fail", at: null, error: "x" }, { state: "todo", at: null, error: null }]), { pass: 1, fail: 1, total: 3 });
assert.equal(new Set(CHECKS.map((c) => c.key)).size, CHECKS.length, "unique keys");
console.log("ALL CHECKLIST TESTS PASSED");
