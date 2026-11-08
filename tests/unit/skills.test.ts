import assert from "node:assert/strict";
import Papa from "papaparse";
import { FEEDS, mapHeaders, normalize, toExport, toNum } from "../../lib/skills/feeds.ts";
import { PLANTED, synthesize } from "../../lib/skills/synth.ts";
import { SKILLS, type Data } from "../../lib/skills/registry.ts";
import { ngramWaste, mineTerms, cannibalization, qsRows } from "../../lib/skills/run/google.ts";
import { fatigue } from "../../lib/skills/run/meta.ts";
import { anomalies, pacing } from "../../lib/skills/run/ops.ts";

const today = new Date("2026-11-07T12:00:00Z");
const raw = synthesize("org-123", "Solenne Skin (test)", today);

// Synthetic → export CSV (the platforms' own column names) → parse → normalize gives the same data.
// This is the same path a client's uploaded CSV takes, so every skill is tested on the upload route too.
const data: Data = {};
for (const f of FEEDS) {
  const rows = raw[f.id];
  assert.ok(rows && rows.length > 0, `synthetic feed ${f.id} is empty`);
  const csv = Papa.unparse(toExport(f, rows));
  const parsed = Papa.parse<Record<string, string>>(csv, { header: true, skipEmptyLines: true });
  assert.deepEqual(mapHeaders(f, parsed.meta.fields ?? []).missing, [], `${f.id} round trip lost columns`);
  data[f.id] = normalize(f, parsed.data);
  assert.equal(data[f.id].length, rows.length);
}

// Deterministic per brand
assert.deepEqual(synthesize("org-123", "Solenne Skin (test)", today).google_campaigns.slice(0, 3), raw.google_campaigns.slice(0, 3));

// Number parsing handles export formatting
assert.equal(toNum("$1,234.50"), 1234.5);
assert.equal(toNum("12.3%"), 12.3);
assert.equal(toNum("--"), 0);
assert.equal(toNum("< 10%"), 10);

// Headers are matched by alias, case and punctuation-insensitively
const meta = FEEDS.find((f) => f.id === "meta_ads")!;
assert.deepEqual(mapHeaders(meta, ["Reporting starts", "campaign name", "Ad set name", "Ad name", "Amount spent", "Impressions", "Reach", "Frequency", "Link clicks", "Results", "Purchase conversion value"]).missing, []);
assert.ok(mapHeaders(meta, ["Day", "Campaign name"]).missing.includes("Amount spent (USD)"));

// ---- Every planted problem is found ----
const accCpa = data.google_campaigns.reduce((a, r) => a + Number(r.cost), 0) / data.google_campaigns.reduce((a, r) => a + Number(r.conversions), 0);
const grams = ngramWaste(data.google_search_terms, accCpa).map((g) => g.gram);
for (const g of ["diy", "jobs", "reddit"]) assert.ok(grams.some((x) => x.includes(g)), `waste n-gram ${g} missing: ${grams}`);

const mined = mineTerms(data).map((m) => m.term);
for (const t of PLANTED.miningTerms) assert.ok(mined.includes(t), `mining missed ${t}: ${mined}`);
assert.ok(!mined.includes("skincare jobs near me"));

const { conflicts } = cannibalization(data);
for (const t of PLANTED.cannibalized) assert.ok(conflicts.some((c) => c.term === t), `cannibalization missed ${t}`);

const qs = qsRows(data);
assert.ok(qs.filter((r) => r.qs <= 4).every((r) => r.saving > 0));

const fat = fatigue(data.meta_ads);
for (const ad of PLANTED.fatiguedAds) assert.equal(fat.find((f) => f.ad === ad)?.status, "Rotate now", `fatigue missed ${ad}`);
assert.ok(fat.filter((f) => f.status === "Rotate now").length <= 3, "fatigue is too trigger-happy");

const an = anomalies(data);
assert.ok(an.some((a) => a.campaign === PLANTED.cpcSpike.campaign && a.metric === "cpc" && a.change > 0), "CPC spike missed");
assert.ok(an.some((a) => a.campaign === PLANTED.convDrop.campaign && a.metric === "cvr" && a.change < 0), "conversion drop missed");

const pace = pacing(data);
assert.ok((pace.find((p) => p.campaign === PLANTED.overpacing)?.pace ?? 0) > 1.05, "overpacing missed");

// Every live skill runs on the round-tripped data and returns a complete result
for (const s of SKILLS.filter((x) => x.run)) {
  const r = s.run!(data);
  assert.ok(r.summary.length > 20, `${s.slug} summary`);
  assert.ok(r.kpis.length > 0, `${s.slug} kpis`);
  assert.ok(r.blocks.length > 0, `${s.slug} blocks`);
  assert.ok(!/NaN|undefined|Infinity/.test(JSON.stringify(r)), `${s.slug} has a broken number: ${JSON.stringify(r).match(/.{40}(NaN|undefined|Infinity).{20}/)?.[0]}`);
  for (const f of s.feeds) assert.ok(FEEDS.some((x) => x.id === f) || s.batch > 1, `${s.slug} needs unknown feed ${f}`);
}
const geo = SKILLS.find((s) => s.slug === "geo-performance-analysis")!.run!(data);
for (const g of PLANTED.badGeos) assert.ok(geo.findings.some((f) => f.title.includes(g)), `geo missed ${g}`);
const dev = SKILLS.find((s) => s.slug === "device-performance-split")!.run!(data);
assert.ok(dev.findings.some((f) => f.title.includes("Mobile") && f.title.includes(PLANTED.weakDevice.campaign)), "device missed");
const hours = SKILLS.find((s) => s.slug === "day-hour-performance-breakdown")!.run!(data);
assert.ok(PLANTED.deadHours.every((h) => hours.findings[0].title.includes(`${h}:00`)), `dead hours: ${hours.findings[0].title}`);
const overlap = SKILLS.find((s) => s.slug === "audience-overlap-analysis")!.run!(data);
assert.ok(overlap.findings.some((f) => f.title.includes(PLANTED.overlapPair[0]) && f.title.includes(PLANTED.overlapPair[1])), "overlap missed");

// Empty data never crashes a skill
for (const s of SKILLS.filter((x) => x.run)) s.run!({});

assert.equal(SKILLS.length, 49);
assert.equal(new Set(SKILLS.map((s) => s.slug)).size, 49);
console.log("skills ok");
