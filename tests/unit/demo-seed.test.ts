import assert from "node:assert/strict";
import { SEED, DEMO_ORG } from "../../scripts/build-demo-seed.ts";
import { ListingSchema, guardListing } from "../../lib/launch/listing.ts";
import { BriefExtraSchema } from "../../lib/briefs/briefs.ts";
import { guardHypothesis, type ClaimIn } from "../../lib/content/hypotheses.ts";

type Row = Record<string, unknown>;
const rowsOf = (table: string): Row[] =>
  SEED.steps.flatMap((s) => {
    if (s.op !== "insert" || s.table !== table) return [];
    if ("rows" in s) return s.rows.map((r) => ({ ...(s.defaults ?? {}), ...r }));
    return s.values.map((v) => ({ ...(s.defaults ?? {}), ...Object.fromEntries(s.columns.map((c, i) => [c, v[i]])) }));
  });

// Base date is a Monday, so whole-week shifting keeps week_of on Mondays.
assert.equal(new Date(`${SEED.base_date}T00:00:00Z`).getUTCDay(), 1, "base date must be a Monday");

// Every inserted row belongs to the demo brand.
for (const s of SEED.steps) {
  if (s.op !== "insert") continue;
  for (const r of rowsOf(s.table)) assert.equal(r.org_id, DEMO_ORG, `${s.table} row outside the demo brand`);
}

// The finished test is a clear, honest win computed by the real maths.
assert.equal(SEED.verdict, "b_wins");
assert.ok((SEED.lift ?? 0) > 0.2);

// Weekly briefs: the extra brief fields match the AI schema; all ideas pass the safety check.
const claims: ClaimIn[] = rowsOf("product_claims").map((c) => ({
  id: String(c.id), claim_text: String(c.claim_text), status: c.status as ClaimIn["status"], source_type: String(c.source_type), has_source: Boolean(c.source_note),
}));
const banned = (rowsOf("brand_profiles")[0].banned_phrases as string[]) ?? [];
const ideas = rowsOf("creative_hypotheses");
assert.ok(ideas.filter((h) => h.source === "weekly_brief").length >= 5);
for (const h of ideas) {
  if (h.brief) {
    const { sales_evidence, ...extra } = h.brief as Row;
    assert.ok(sales_evidence, "brief should carry its sales evidence");
    BriefExtraSchema.parse(extra);
  }
  const g = guardHypothesis(
    { title: String(h.title), hypothesis: String(h.hypothesis), example_hook_line: String(h.example_hook_line ?? ""), creative_outline: String(h.creative_outline ?? ""),
      claim_refs: [], pattern_refs: [1], video_refs: [] },
    { claims, banned, patternCount: 1, exampleCount: 0 },
  );
  assert.notEqual(g.status, "blocked", `demo idea "${h.title}" would be blocked: ${JSON.stringify(g.findings)}`);
}

// Listings match the AI schema and pass the listing guard.
for (const d of rowsOf("listing_drafts")) {
  const l = ListingSchema.parse(d.listing);
  assert.notEqual(guardListing(l, claims, banned).status, "blocked", "demo listing would be blocked");
}

// Tables the seed writes to (the database refuses anything outside public).
const tables = new Set(SEED.steps.map((s) => s.table));
for (const t of ["products", "shop_order_lines", "shop_videos", "experiments", "experiment_readouts", "listing_approvals"]) assert.ok(tables.has(t), `seed is missing ${t}`);

console.log("ALL DEMO SEED TESTS PASSED");

// Creative teardowns: a realistic mix, valid against the real schema, every frame has an illustration on disk.
import { existsSync } from "node:fs";
const tds = rowsOf("creative_teardowns");
assert.equal(tds.filter((t) => t.cohort === "top").length, 6);
assert.equal(tds.filter((t) => t.cohort === "weak").length, 4);
const frameRows = rowsOf("teardown_frames");
assert.ok(frameRows.length >= 30);
for (const f of frameRows) {
  assert.equal(f.storage_path, `${DEMO_ORG}/${f.teardown_id}/${f.n}.jpg`);
  assert.ok(existsSync(`public/demo/teardown/${f.teardown_id}/${f.n}.jpg`), `missing illustration for ${f.teardown_id}/${f.n} (run scripts/render-demo-frames.mjs)`);
}
const tdRun = rowsOf("teardown_runs")[0];
assert.ok((tdRun.findings as unknown[]).length > 5, "demo run should carry findings");
console.log("ALL DEMO TEARDOWN TESTS PASSED");
