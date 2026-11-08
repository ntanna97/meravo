import assert from "node:assert/strict";
import Papa from "papaparse";
import { FEEDS, mapHeaders, normalize, toExport, toNum } from "../../lib/skills/feeds.ts";
import { PLANTED, synthesize } from "../../lib/skills/synth.ts";
import { PLANTED_MEASURE } from "../../lib/skills/synth-measure.ts";
import { PLANTED_CREATIVE } from "../../lib/skills/synth-creative.ts";
import { PLANTED_SEARCH } from "../../lib/skills/synth-search.ts";
import { sampleData } from "../../lib/skills/sample.ts";
import { fitCurves, marginalAt, daily, BREAK_EVEN_ROAS } from "../../lib/skills/run/measure.ts";
import { attribute, readTests, compare, sampleSize } from "../../lib/skills/run/journey.ts";
import { SKILLS, type Data } from "../../lib/skills/registry.ts";
import { ngramWaste, mineTerms, cannibalization, qsRows } from "../../lib/skills/run/google.ts";
import { fatigue } from "../../lib/skills/run/meta.ts";
import { anomalies, pacing } from "../../lib/skills/run/ops.ts";

const today = new Date("2026-11-07T12:00:00Z");
const raw = sampleData("org-123", "Solenne Skin (test)", today);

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

// ---- Batch 2 planted answers ----
const curves = fitCurves(data);
const blended = curves.reduce((a, c) => a + c.revenue, 0) / curves.reduce((a, c) => a + c.spend, 0);
const mOf = (n: string) => { const c = curves.find((x) => x.channel === n)!; return marginalAt(c, daily(c)); };
void blended;
assert.ok(mOf(PLANTED_MEASURE.saturated) < BREAK_EVEN_ROAS, `saturation missed: ${mOf(PLANTED_MEASURE.saturated)}`);
for (const h of PLANTED_MEASURE.headroom) assert.ok(mOf(h) >= BREAK_EVEN_ROAS * 1.25, `${h} should be scaling: ${mOf(h)}`);
for (const h of PLANTED_MEASURE.headroom) assert.ok(mOf(h) > mOf(PLANTED_MEASURE.saturated), `headroom missed ${h}`);
const mix = SKILLS.find((s) => s.slug === "channel-mix-optimizer")!.run!(data);
assert.ok(mix.findings.some((f) => f.title.startsWith("Cut") && f.title.includes(PLANTED_MEASURE.saturated)), "mix should cut retargeting");
const alloc = SKILLS.find((s) => s.slug === "ad-spend-allocator")!.run!(data);
assert.ok(alloc.findings.some((f) => f.title.includes(PLANTED_MEASURE.testing) && f.title.includes("test")), "TikTok should be a test");
const { table } = attribute(data.conversion_paths);
assert.ok(table.get(PLANTED_MEASURE.firstTouchHeavy)!["First click"].conv > table.get(PLANTED_MEASURE.firstTouchHeavy)!["Last click"].conv * 2);
assert.ok(table.get(PLANTED_MEASURE.lastTouchHeavy)!["Last click"].conv > table.get(PLANTED_MEASURE.lastTouchHeavy)!["Data-driven"].conv);
const totalConv = data.conversion_paths.reduce((a, p) => a + Number(p.conversions), 0);
for (const m of ["Linear", "Position based", "Data-driven"] as const) {
  const sum = [...table.values()].reduce((a, t) => a + t[m].conv, 0);
  assert.ok(Math.abs(sum - totalConv) < 1e-6 * totalConv + 1e-6, `${m} credit doesn't add up: ${sum} vs ${totalConv}`);
}
const paths = SKILLS.find((s) => s.slug === "conversion-path-analysis")!.run!(data);
assert.ok(paths.findings[0].title.includes(PLANTED_MEASURE.checkoutLeak.source) && paths.findings[0].title.includes(PLANTED_MEASURE.checkoutLeak.device), `leak: ${paths.findings[0].title}`);
const rt = SKILLS.find((s) => s.slug === "retargeting-window-analysis")!.run!(data);
assert.ok(rt.findings.some((f) => f.title.includes(`${PLANTED_MEASURE.lagFast.source} visitors to ${PLANTED_MEASURE.lagFast.window} days`)), "fast window");
assert.ok(rt.findings.some((f) => f.title.includes(`${PLANTED_MEASURE.lagSlow.source} visitors to ${PLANTED_MEASURE.lagSlow.window} days`)), `slow window: ${rt.findings.map((f) => f.title)}`);
const tests = readTests(data);
const tv = (n: string) => tests.find((t) => t.test === n)!;
assert.ok(tv(PLANTED_MEASURE.winningTest).sig && tv(PLANTED_MEASURE.winningTest).lift > 0);
assert.ok(tv(PLANTED_MEASURE.underpowered).nA < tv(PLANTED_MEASURE.underpowered).need);
assert.ok(tv(PLANTED_MEASURE.simpson).srm, "uneven device split should be caught");
// 10,000 / 250 vs 10,000 / 300 → z ≈ 2.16 (the skill file's worked example says 2.28, which is an arithmetic slip)
assert.ok(Math.abs(compare(10000, 250, 10000, 300).z - 2.16) < 0.02);
assert.ok(Math.abs(sampleSize(0.05, 0.1) - 31200) < 1500, `sample size ${sampleSize(0.05, 0.1)}`);
const fc = SKILLS.find((s) => s.slug === "roas-forecasting")!.run!(data);
assert.ok(/Next 30 days/.test(fc.kpis[0].label));
const diag = SKILLS.find((s) => s.slug === "cpa-diagnostics")!.run!(data);
assert.ok(diag.findings.some((f) => f.title.includes(PLANTED.convDrop.campaign) || f.title.includes(PLANTED.cpcSpike.campaign)), `cpa diag: ${diag.findings.map((f) => f.title)}`);
const bids = SKILLS.find((s) => s.slug === "bid-strategy-recommendations")!.run!(data);
assert.ok(bids.findings.some((f) => f.title.includes(PLANTED.wasteCampaign)), "Maximize clicks campaign should change");

// ---- Batch 3 planted answers ----
const run = (slug: string) => SKILLS.find((s) => s.slug === slug)!.run!(data);
const titles = (slug: string) => run(slug).findings.map((f) => f.title).join(" || ");
assert.ok(titles("linkedin-ads-audit").includes(`${PLANTED_CREATIVE.liBroad}: audience is too broad`));
assert.ok(titles("linkedin-ads-audit").includes(`${PLANTED_CREATIVE.liForm}: only`));
assert.ok(titles("linkedin-ads-audit").includes(PLANTED_CREATIVE.liTextAd), titles("linkedin-ads-audit"));
assert.ok(titles("reddit-ads-audit").includes(`${PLANTED_CREATIVE.rdBig} is too broad`));
assert.ok(titles("reddit-ads-audit").includes(PLANTED_CREATIVE.rdPromo));
assert.ok(titles("ad-extension-audit").includes(`${PLANTED_CREATIVE.missingSitelinks} is missing sitelink`));
assert.ok(titles("ad-extension-audit").includes(PLANTED_CREATIVE.outdatedAsset));
assert.ok(run("landing-page-audit").findings[0].title.startsWith(PLANTED_CREATIVE.mismatchPage));
assert.ok(run("landing-page-audit-39").findings[0].title.startsWith(PLANTED_CREATIVE.slowPage));
assert.ok(titles("competitor-creative-analysis").includes(PLANTED_CREATIVE.gapAngle));
assert.ok(titles("competitor-teardown").includes(PLANTED_CREATIVE.weakCompetitorCta));
assert.ok(/utm_source=google&utm_medium=cpc&utm_campaign=holiday_gift_sets-us-\d{6}-/.test(JSON.stringify(run("utm-tracking-generator"))));
const names = run("campaign-naming-convention-builder").downloads![0].rows.map((r) => String(r["New name"]));
assert.ok(names.includes("GG_SALES_BOF_BRAND_Brand_US") && names.some((n) => n.startsWith("META_SALES_BOF_RT_")), names.join(", "));
assert.equal(new Set(names).size, names.length, "renames must be unique");

// ---- Batch 4 planted answers ----
assert.ok(titles("ai-visibility-audit").includes("best vitamin c serum for"), titles("ai-visibility-audit"));
const mon = titles("brand-answer-monitoring");
assert.ok(mon.includes("Wrong price") && mon.includes("fragrance") && mon.includes(PLANTED_SEARCH.discontinued), mon);
assert.ok(!JSON.stringify(run("brand-answer-monitoring").blocks[0]).includes("costs $38"), "a correct price must not be flagged");
assert.ok(titles("citation-source-gap-finder").includes("example/") && run("citation-source-gap-finder").findings[0].impact === "Attainability 3/3");
const seo = titles("e2e-seo-assistant");
assert.ok(seo.includes(`${PLANTED_SEARCH.noindexPage} is set to noindex`) && seo.includes(`${PLANTED_SEARCH.orphanPage} is an orphan`), seo);
assert.ok(JSON.stringify(run("e2e-seo-assistant").blocks[0]).includes(PLANTED_SEARCH.strikingKeyword));
assert.ok(run("e2e-seo-assistant").summary.includes(PLANTED_SEARCH.gapKeyword));
assert.ok(run("content-aeo-optimizer").findings.length >= 2);
assert.ok(run("programmatic-seo-playbook").findings[0].title.startsWith(`Play #${PLANTED_SEARCH.topPlay}`));
assert.ok(JSON.stringify(run("programmatic-seo-playbook")).includes("110,000"), "playbook must quote the skill's numbers");
assert.ok(run("programmatic-seo-builder").downloads![0].rows.length > 50);
const rep = run("content-repurposer");
for (const b of rep.blocks) if (b.kind === "text" && b.title.startsWith("LinkedIn")) assert.equal(new Set(b.body).size, b.body.length, "a LinkedIn post repeats a line");
assert.equal(run("email-sequence-writer").blocks[0].kind === "table" && (run("email-sequence-writer").blocks[0] as { rows: unknown[] }).rows.length, 5);
assert.ok(titles("icp-research-assistant").includes("too expensive"));

// Empty data never crashes a skill
for (const s of SKILLS.filter((x) => x.run)) s.run!({});

assert.equal(SKILLS.length, 49);
assert.equal(new Set(SKILLS.map((s) => s.slug)).size, 49);
console.log("skills ok");
