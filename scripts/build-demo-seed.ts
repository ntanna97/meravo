// Builds the "Demo Beauty Co." sample brand as a list of insert/update steps for private.demo_seed.
// Uses the real planning and results maths so the demo test looks exactly like a real one.
// Run:  node --experimental-strip-types scripts/build-demo-seed.ts --sql > supabase/migrations/<new timestamp>_demo_seed_data.sql
//       (a NEW migration each time the sample data changes; Neil pastes it into the SQL Editor, then presses Reset demo)
//       (without --sql it prints the JSON, for checking)
// Everything here is invented sample data. No real people, shops or handles.
import { buildVariants, decisionRule, experimentCode, planFeasibility, setupSteps, type IdeaForPlan } from "../lib/experiments/plan.ts";
import { analyzeTest } from "../lib/experiments/analyze.ts";
import type { DailyRow } from "../lib/experiments/results.ts";
import { label } from "../lib/content/tags.ts";
import { demoTeardowns } from "./demo-teardowns.ts";

export const DEMO_ORG = "de300000-0000-4000-a000-000000000001";
export const DEMO_NAME = "Demo Beauty Co.";
export const BASE = "2026-10-19"; // a Monday; the database moves dates forward in whole weeks

let n = 1;
const id = () => `de300000-0000-4000-a000-${(++n).toString(16).padStart(12, "0")}`;
let seed = 20261019;
const rand = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
const pick = <T,>(xs: T[]) => xs[Math.floor(rand() * xs.length)];
const day = (offset: number) => { const d = new Date(`${BASE}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + offset); return d.toISOString().slice(0, 10); };
const at = (offset: number, hour = 9) => `${day(offset)}T${String(hour).padStart(2, "0")}:00:00+00:00`;
const money = (x: number) => Math.round(x * 100) / 100;

type Step =
  | { op: "insert"; table: string; defaults?: Record<string, unknown>; rows: Record<string, unknown>[] }
  | { op: "insert"; table: string; defaults?: Record<string, unknown>; columns: string[]; values: unknown[][] }
  | { op: "update"; table: string; id: string; set: Record<string, unknown> };
const steps: Step[] = [];
// To keep the seed small: values shared by every row (like org_id) go once in `defaults`,
// and multi-row steps are stored as a column list + value arrays.
const insert = (table: string, rows: Record<string, unknown>[]) => {
  if (!rows.length) return;
  if (rows.length === 1) { steps.push({ op: "insert", table, rows }); return; }
  const defaults: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(rows[0])) {
    if (rows.every((r) => JSON.stringify(r[k]) === JSON.stringify(v))) defaults[k] = v;
  }
  const columns = Object.keys(rows[0]).filter((k) => !(k in defaults));
  steps.push({ op: "insert", table, defaults, columns, values: rows.map((r) => columns.map((c) => r[c] ?? null)) });
};
const update = (table: string, rowId: string, set: Record<string, unknown>) => steps.push({ op: "update", table, id: rowId, set });
const org = { org_id: DEMO_ORG };

// ---------------------------------------------------------------- brand + products + claims
insert("brand_profiles", [{
  ...org,
  positioning: "Clean, fragrance-free hydration for skin that feels tight by midday. Simple routines, honest results.",
  target_audience: "Women 22–38 with dry or combination skin who shop TikTok for skincare and want a short routine.",
  tone_of_voice: "Warm, plain-spoken and a little playful. Show, don't hype. Never clinical or preachy.",
  banned_phrases: ["miracle", "cure", "anti-aging breakthrough", "dermatologist recommended"],
  channel_priorities: ["tiktok_shop", "shopify_dtc"],
  monthly_budget: "5k_20k",
  shop_fee_pct: 8,
}]);

const P = {
  dew: { id: id(), name: "Dew Drop Hydrating Serum", category: "Serum", price: 2800, cost: 610, size: "30 ml", sku: "DEW-30" },
  cloud: { id: id(), name: "Cloud Barrier Cream", category: "Moisturiser", price: 3450, cost: 780, size: "50 ml", sku: "CLOUD-50" },
  lip: { id: id(), name: "Overnight Lip Mask", category: "Lip care", price: 1800, cost: 320, size: "15 g", sku: "LIP-15" },
};
insert("products", [
  { ...org, id: P.dew.id, name: P.dew.name, category: P.dew.category, price_cents: P.dew.price, currency: "USD", size: P.dew.size, unit_cost_cents: P.dew.cost,
    ingredients: "Aqua, Glycerin, Niacinamide, Sodium Hyaluronate, Panthenol, Betaine, Allantoin, Sodium PCA, Xanthan Gum, Phenoxyethanol, Ethylhexylglycerin",
    description: "A lightweight, fragrance-free serum with sodium hyaluronate and niacinamide. It sinks in fast, sits well under makeup and keeps skin feeling comfortable through the day. Use morning and night on clean skin, before moisturiser." },
  { ...org, id: P.cloud.id, name: P.cloud.name, category: P.cloud.category, price_cents: P.cloud.price, currency: "USD", size: P.cloud.size, unit_cost_cents: P.cloud.cost,
    ingredients: "Aqua, Caprylic/Capric Triglyceride, Glycerin, Squalane, Ceramide NP, Ceramide AP, Ceramide EOP, Cholesterol, Phytosphingosine, Shea Butter, Cetearyl Alcohol, Phenoxyethanol",
    description: "A rich but non-greasy cream with three ceramides and squalane, made for dry, tight-feeling skin. Fragrance-free and vegan. Apply after serum, morning and night." },
  { ...org, id: P.lip.id, name: P.lip.name, category: P.lip.category, price_cents: P.lip.price, currency: "USD", size: P.lip.size, unit_cost_cents: P.lip.cost,
    ingredients: null, description: "A thick overnight balm for dry lips." },
]);
const C = { dewHa: id(), dewFf: id(), dewAbs: id(), cloudCer: id(), cloudVegan: id(), lipVegan: id() };
insert("product_claims", [
  { ...org, id: C.dewHa, product_id: P.dew.id, claim_text: "Contains sodium hyaluronate and 4% niacinamide", source_type: "lab_report", source_note: "Supplier certificate of analysis, formula v3", status: "verified" },
  { ...org, id: C.dewFf, product_id: P.dew.id, claim_text: "Fragrance-free", source_type: "brand_supplied", source_note: "Full INCI list on file; no added fragrance or essential oils", status: "verified" },
  { ...org, id: C.dewAbs, product_id: P.dew.id, claim_text: "Absorbs in under 30 seconds (in-house test, 20 people)", source_type: "other", source_note: "In-house panel, Sept 2026, report on file", status: "verified" },
  { ...org, id: C.cloudCer, product_id: P.cloud.id, claim_text: "Contains ceramides NP, AP and EOP", source_type: "lab_report", source_note: "Formula sheet v2", status: "verified" },
  { ...org, id: C.cloudVegan, product_id: P.cloud.id, claim_text: "Vegan and fragrance-free", source_type: "regulatory", source_note: "Vegan certification #DEMO-1182", status: "verified" },
  { ...org, id: C.lipVegan, product_id: P.lip.id, claim_text: "Vegan formula", source_type: "brand_supplied", source_note: null, status: "unverified" },
]);

// ---------------------------------------------------------------- orders, ad spend
const DAYS = 56; // eight weeks of history, ending yesterday
const uOrders = id(), uAds = id(), uVideos = id();
const upload = (uid: string, kind: string, file: string, saved: number, created: number) => ({
  ...org, id: uid, kind, file_name: file, rows: [{ sample: "demo" }], status: "completed", saved_rows: saved,
  period_start: day(-DAYS), period_end: day(-1), created_at: at(created, 8), completed_at: at(created, 8),
});
const lines: Record<string, unknown>[] = [];
let orderNo = 577000900000;
for (let d = -DAYS; d <= -1; d++) {
  const ramp = 1 + (d + DAYS) / DAYS; // sales grow over the eight weeks
  for (const [p, base] of [[P.dew, 5], [P.cloud, 3], [P.lip, 1.5]] as const) {
    const units = Math.max(1, Math.round(base * ramp * (0.7 + rand() * 0.6)));
    const orders = Math.max(1, Math.round(units / 3)); // a few order lines a day, several units each, keeps the seed small
    for (let i = 0; i < orders; i++) {
      const qty = i < orders - 1 ? Math.floor(units / orders) : units - Math.floor(units / orders) * (orders - 1);
      const discount = rand() < 0.4 ? 0.1 : 0;
      const sales = money((p.price / 100) * qty * (1 - discount));
      const r = rand();
      const status = r < 0.03 ? "refunded" : r < 0.05 ? "cancelled" : "completed";
      lines.push({ ...org, upload_id: uOrders, order_ref: String(++orderNo), line_no: 1, order_date: day(d), status,
        product_id: p.id, product_name: p.name, sku: p.sku, quantity: qty, net_sales_usd: sales, refund_usd: status === "refunded" ? sales : 0 });
    }
  }
}
const ads: Record<string, unknown>[] = [];
for (let d = -DAYS; d <= -1; d++) {
  for (const [campaign, budget, roas] of [["Prospecting - Dew Drop", 45, 2.6], ["Retargeting - Cloud Cream", 20, 3.4]] as const) {
    const spend = money(budget * (0.8 + rand() * 0.4));
    const impressions = Math.round(spend * (110 + rand() * 30));
    const clicks = Math.round(impressions * (0.009 + rand() * 0.004));
    const gmv = money(spend * roas * (0.75 + rand() * 0.5));
    ads.push({ ...org, upload_id: uAds, day: day(d), campaign, spend_usd: spend, impressions, clicks, conversions: Math.round(gmv / 30), gmv_usd: gmv });
  }
}
insert("commerce_uploads", [
  upload(uOrders, "shop_orders", "tiktok-shop-orders-last-8-weeks.csv", lines.length, -1),
  upload(uAds, "ad_spend", "tiktok-ads-spend-last-8-weeks.csv", ads.length, -1),
]);
insert("shop_order_lines", lines);
insert("ad_spend_daily", ads);

// ---------------------------------------------------------------- TikTok Shop videos + labels
type Arch = { caption: string[]; hook_type: string; format: string; demo_style: string; cta: string; tone: string; creator_type: string; claim_types: string[]; per1k: number };
const ARCH: Arch[] = [
  { caption: ["Dry by noon? Watch this", "Tight skin by lunch? Try this", "If your face feels tight by 2pm…"], hook_type: "problem_callout", format: "talking_head", demo_style: "application_on_skin", cta: "shop_link", tone: "relatable", creator_type: "everyday_user", claim_types: ["sensory", "ingredient"], per1k: 46 },
  { caption: ["Morning vs evening: day 14", "Two weeks of this serum, no filter", "Before / after a week of the cream"], hook_type: "before_after", format: "before_after", demo_style: "results_reveal", cta: "shop_link", tone: "skeptical", creator_type: "everyday_user", claim_types: ["efficacy"], per1k: 38 },
  { caption: ["Texture check on this serum", "The texture of this cream though", "ASMR: serum texture"], hook_type: "curiosity_gap", format: "voiceover_broll", demo_style: "texture_shot", cta: "shop_link", tone: "calm", creator_type: "influencer", claim_types: ["sensory"], per1k: 29 },
  { caption: ["What niacinamide actually does", "Esthetician explains ceramides", "Reading the ingredient list with me"], hook_type: "tutorial_promise", format: "tutorial", demo_style: "ingredient_explainer", cta: "shop_link", tone: "educational", creator_type: "esthetician", claim_types: ["ingredient"], per1k: 33 },
  { caption: ["Honest review after a month", "Is it worth $28? My review", "Rating every step of my routine"], hook_type: "question", format: "review", demo_style: "application_on_skin", cta: "link_in_bio", tone: "skeptical", creator_type: "influencer", claim_types: ["price_value"], per1k: 15 },
  { caption: ["Unboxing my skincare haul", "PR unboxing!!", "Everything I bought on TikTok Shop"], hook_type: "other", format: "unboxing", demo_style: "packaging_only", cta: "none", tone: "aspirational", creator_type: "influencer", claim_types: [], per1k: 9 },
  { caption: ["POV: your serum finally sinks in", "GRWM for a 7am flight", "GRWM: no-makeup makeup"], hook_type: "pov", format: "grwm", demo_style: "application_on_skin", cta: "shop_link", tone: "relatable", creator_type: "everyday_user", claim_types: ["sensory"], per1k: 24 },
];
const CREATORS = [
  { handle: "maya.skin.diary.demo", name: "Maya (demo)", followers: 48200, verified: false, seller: true },
  { handle: "glowwithjen.demo", name: "Jen (demo)", followers: 212000, verified: true, seller: true },
  { handle: "esthetician.priya.demo", name: "Priya, esthetician (demo)", followers: 86400, verified: false, seller: true },
  { handle: "dryskin.dan.demo", name: "Dan (demo)", followers: 9400, verified: false, seller: false },
  { handle: "the.routine.edit.demo", name: "The Routine Edit (demo)", followers: 133000, verified: false, seller: true },
  { handle: "skincare.sam.demo", name: "Sam (demo)", followers: 27300, verified: false, seller: true },
  { handle: "lena.reviews.demo", name: "Lena (demo)", followers: 61800, verified: false, seller: false },
  { handle: "haul.queen.demo", name: "Haul Queen (demo)", followers: 540000, verified: true, seller: true },
  { handle: "nora.grwm.demo", name: "Nora (demo)", followers: 15600, verified: false, seller: true },
  { handle: "tessa.texture.demo", name: "Tessa (demo)", followers: 38900, verified: false, seller: false },
];
const archCreators: Record<string, string[]> = {
  problem_callout: ["maya.skin.diary.demo", "dryskin.dan.demo", "skincare.sam.demo"],
  before_after: ["maya.skin.diary.demo", "lena.reviews.demo", "skincare.sam.demo"],
  curiosity_gap: ["tessa.texture.demo", "glowwithjen.demo"],
  tutorial_promise: ["esthetician.priya.demo", "the.routine.edit.demo"],
  question: ["lena.reviews.demo", "glowwithjen.demo"],
  other: ["haul.queen.demo", "glowwithjen.demo"],
  pov: ["nora.grwm.demo", "the.routine.edit.demo"],
};
const videos: Record<string, unknown>[] = [];
const labels: Record<string, unknown>[] = [];
type Vid = { ref: string; productId: string; creator: string; caption: string; product: string; views: number; gmv: number; arch: Arch };
const vids: Vid[] = [];
// Real accounts don't line hook and format up one-to-one: every third video of a style uses a second format,
// so "What's selling" shows different rows for hook and format. No extra random draws (keeps the rest stable).
const ALT_FORMAT: Record<string, string> = { problem_callout: "voiceover_broll", before_after: "talking_head", curiosity_gap: "tutorial", tutorial_promise: "talking_head", question: "talking_head", other: "voiceover_broll", pov: "talking_head" };
const usedCaption = new Set<string>();
for (let i = 0; i < 48; i++) {
  const arch = ARCH[i % ARCH.length];
  const product = i % 5 === 4 ? P.cloud : i % 7 === 6 ? P.lip : P.dew;
  const views = Math.round(4000 + Math.exp(rand() * 3.2) * 3000);
  const gmv = money((views / 1000) * arch.per1k * (0.55 + rand() * 0.9) * (product === P.lip ? 0.6 : 1));
  const ref = `73000000000${String(i * 7919 + 101).padStart(8, "0")}`;
  const creator = pick(archCreators[arch.hook_type]);
  // One creator never posts the same caption twice (it read like a duplicate on the teardown page).
  const drawn = pick(arch.caption);
  const caption = [drawn, ...arch.caption, ...arch.caption.map((c) => `${c} (part 2)`)].find((c) => !usedCaption.has(`${creator}\u0001${c}`))!;
  usedCaption.add(`${creator}\u0001${caption}`);
  const format = i % 3 === 2 ? ALT_FORMAT[arch.hook_type] ?? arch.format : arch.format;
  vids.push({ ref, productId: product.id, creator, caption, product: product.name, views, gmv, arch });
  videos.push({ ...org, upload_id: uVideos, snapshot_date: day(-1), video_ref: ref, tiktok_id: ref, creator, posted_on: day(-Math.floor(1 + rand() * (DAYS - 1))),
    caption, product_name: product.name, product_id: product.id, views, gmv_usd: gmv, orders: Math.max(0, Math.round(gmv / (product.price / 100))) });
  labels.push({ ...org, video_ref: ref, hook_type: arch.hook_type, hook_text: caption, format, demo_style: arch.demo_style, cta: arch.cta,
    creator_type: arch.creator_type, tone: arch.tone, claim_types: arch.claim_types, confidence: 0.8, source: "ai", model: "claude-haiku-5-5", labelled_at: at(-1, 9) });
}
insert("commerce_uploads", [upload(uVideos, "shop_videos", "tiktok-shop-video-performance.csv", videos.length, -1)]);
insert("shop_videos", videos);
insert("shop_video_labels", labels);

const dewVids = vids.filter((v) => v.product === P.dew.name);
const overall = money(dewVids.reduce((s, v) => s + v.gmv, 0) / dewVids.reduce((s, v) => s + v.views, 0) * 1000);
const top = [...dewVids].sort((a, b) => b.gmv - a.gmv).slice(0, 3)
  .map((v) => ({ creator: v.creator, caption: v.caption, gmv: v.gmv, views: v.views, gmv_per_1k: money((v.gmv / v.views) * 1000) }));

// ---------------------------------------------------------------- weekly briefs (three weeks) + ideas
type Brief = { title: string; hypothesis: string; hook_type: string; format: string; demo_style: string; cta: string; control: string; hook: string; outline: string; rationale: string; confidence: number; uncertainty: string; risks: string[]; claims: string[];
  variants: string[]; shots: string[]; creator: string };
const briefRow = (runId: string, product: string, rank: number, b: Brief, source: "weekly_brief" | "ideas", created: number) => ({
  ...org, id: id(), product_id: product, hypothesis_run_id: runId, rank, title: b.title, hypothesis: b.hypothesis, hook_type: b.hook_type, format: b.format, demo_style: b.demo_style,
  cta: b.cta, control: b.control, primary_metric: "gmv_per_1k_views", example_hook_line: b.hook, creative_outline: b.outline, rationale: b.rationale, confidence: b.confidence,
  uncertainty: b.uncertainty, risks: b.risks, claim_ids: b.claims, evidence_patterns: [], evidence_video_ids: [], guard_status: "ok", guard_findings: [], source,
  created_at: at(created, 8),
  brief: source === "weekly_brief" ? { hook_variants: b.variants, shot_list: b.shots, creator_profile: b.creator, target_gmv_per_1k: overall, sales_evidence: { overall_gmv_per_1k: overall, top } } : null,
});
const run = (product: string, kind: "weekly_brief" | "ideas", weekOffset: number, summary: string) => ({
  ...org, id: id(), product_id: product, status: "completed", kind, week_of: kind === "weekly_brief" ? day(weekOffset) : null, summary, model: "claude-sonnet-5-5", cost_usd: 0.04,
  evidence: { sales: { overall, topSellers: top } }, created_at: at(weekOffset, 8), completed_at: at(weekOffset, 8),
});

const B_PROBLEM: Brief = {
  title: "Dry-by-noon problem hook, applied on skin",
  hypothesis: "Videos that open by calling out tight, dry skin at midday and then show the serum going on will earn more sales per 1,000 views than our usual talking-head reviews for Dew Drop Hydrating Serum.",
  hook_type: "problem_callout", format: "talking_head", demo_style: "application_on_skin", cta: "shop_link",
  control: "Our usual talking-head review with the product held to camera.",
  hook: "Dry by noon? Watch this.",
  outline: "0–2s: close-up of tight skin, the line 'Dry by noon?'. 2–8s: one pump, press into skin. 8–15s: 'sinks in fast, no fragrance'. 15–20s: tap the orange cart.",
  rationale: "Problem-callout videos are this brand's best sellers per 1,000 views, about 1.7× the typical video, across 7 videos and 3 creators.",
  confidence: 0.62, uncertainty: "Only 7 problem-callout videos so far, and labels are from captions.", risks: ["Don't promise all-day results: say how it feels, not how long it lasts."],
  claims: [C.dewFf, C.dewAbs],
  variants: ["Dry by noon? Watch this.", "If your face feels tight by 2pm, this is for you.", "My skin used to feel like paper by lunch."],
  shots: ["0–2s: close-up of the problem, text on screen", "2–8s: one pump, pressed into cheeks", "8–15s: touch test, 'not sticky'", "15–20s: product on the counter, tap the orange cart"],
  creator: "Everyday users with dry skin, 10k–60k followers, who already sell on TikTok Shop.",
};
const B_BEFORE: Brief = {
  title: "Two-week morning vs evening diary",
  hypothesis: "A two-week 'morning vs evening' diary will earn more sales per 1,000 views than a single-day review for Dew Drop Hydrating Serum.",
  hook_type: "before_after", format: "before_after", demo_style: "results_reveal", cta: "shop_link",
  control: "A single-day first-impressions review.",
  hook: "Day 1 vs day 14, same light, no filter.",
  outline: "Day 1 clip, quick routine, day 14 clip in the same light, how skin feels now, orange cart.",
  rationale: "Before/after videos sell at about 1.4× the typical video for this brand.",
  confidence: 0.48, uncertainty: "Results reveals tempt creators into big claims. Needs a careful brief.", risks: ["No 'cured' or 'fixed' wording; describe feel and look only.", "Same lighting both days, or it's misleading."],
  claims: [C.dewHa],
  variants: ["Day 1 vs day 14, same light, no filter.", "I used one serum for two weeks. Here's my skin.", "Two weeks, one serum, honest update."],
  shots: ["0–3s: day 1 close-up", "3–10s: routine, one pump", "10–16s: day 14 close-up, same light", "16–22s: how it feels now, orange cart"],
  creator: "Creators who post routine diaries, 20k–100k followers.",
};
const B_TEXTURE: Brief = {
  title: "Esthetician ingredient explainer",
  hypothesis: "An esthetician explaining niacinamide and hyaluronate while applying the serum will earn more sales per 1,000 views than an unboxing for Dew Drop Hydrating Serum.",
  hook_type: "tutorial_promise", format: "tutorial", demo_style: "ingredient_explainer", cta: "shop_link",
  control: "A haul or unboxing video.",
  hook: "What niacinamide actually does, in 20 seconds.",
  outline: "Hook, two ingredients in plain words, apply, 'fragrance-free', orange cart.",
  rationale: "Explainer videos sell at about 1.2× typical; unboxings sell at 0.3× typical.",
  confidence: 0.41, uncertainty: "Only 2 esthetician creators in the data so far.", risks: ["Keep it cosmetic: no treatment or medical wording."],
  claims: [C.dewHa, C.dewFf],
  variants: ["What niacinamide actually does, in 20 seconds.", "An esthetician reads this ingredient list.", "Two ingredients I look for in a serum."],
  shots: ["0–2s: hook to camera", "2–10s: two ingredients, on-screen text", "10–16s: apply on skin", "16–20s: orange cart"],
  creator: "Licensed estheticians with 30k+ followers and a calm, educational style.",
};
const B_UNBOX: Brief = {
  title: "Haul-style unboxing",
  hypothesis: "Haul-style unboxing videos will earn more sales per 1,000 views than our current talking-head reviews for Dew Drop Hydrating Serum.",
  hook_type: "other", format: "unboxing", demo_style: "packaging_only", cta: "shop_link",
  control: "Our usual talking-head review.", hook: "Everything I got this week!", outline: "Unbox, packaging close-ups, quick swatch.",
  rationale: "Large reach, but unboxings sell well below typical for this brand.", confidence: 0.2, uncertainty: "Low sales per view so far.", risks: [], claims: [],
  variants: ["Everything I got this week!", "TikTok Shop haul, part 3"], shots: ["0–3s: box open", "3–10s: products out", "10–15s: swatch"], creator: "Haul creators with big reach.",
};

const run3 = run(P.dew.id, "weekly_brief", -21, "Problem-callout videos sell best per view. Test the dry-by-noon hook against the usual review.");
const run2 = run(P.dew.id, "weekly_brief", -7, "The dry-by-noon test won. Scale it with more creators, and try a two-week diary next.");
const run1 = run(P.dew.id, "weekly_brief", 0, "Problem hooks still lead at about 1.7× typical. Before/after diaries are next best. Unboxings keep underselling.");
const runIdeas = run(P.cloud.id, "ideas", -10, "Two ideas for Cloud Barrier Cream built on the ceramide claim.");
insert("hypothesis_runs", [run3, run2, run1, runIdeas]);
const h3a = briefRow(run3.id, P.dew.id, 1, B_PROBLEM, "weekly_brief", -21);
const h3b = briefRow(run3.id, P.dew.id, 2, B_UNBOX, "weekly_brief", -21);
const h2a = briefRow(run2.id, P.dew.id, 1, { ...B_PROBLEM, title: "Dry-by-noon hook, three new creators", confidence: 0.7, rationale: "Won last test: sales per 1,000 views up about 40%. Spread it across more creators." }, "weekly_brief", -7);
const h2b = briefRow(run2.id, P.dew.id, 2, B_TEXTURE, "weekly_brief", -7);
const h1 = [B_PROBLEM, B_BEFORE, B_TEXTURE].map((b, i) => briefRow(run1.id, P.dew.id, i + 1, i === 0 ? { ...b, title: "Dry-by-noon hook, morning-commute version" } : b, "weekly_brief", 0));
const idea1 = briefRow(runIdeas.id, P.cloud.id, 1, { ...B_TEXTURE, title: "Ceramides explained by an esthetician", hypothesis: "An esthetician explaining the three ceramides while applying the cream will earn more sales per 1,000 views than a haul video for Cloud Barrier Cream.", claims: [C.cloudCer] }, "ideas", -10);
const idea2 = briefRow(runIdeas.id, P.cloud.id, 2, { ...B_PROBLEM, title: "Tight-skin problem hook for the cream", hypothesis: "Videos that open on tight, dry skin and show the cream going on will earn more sales per 1,000 views than our usual review for Cloud Barrier Cream.", claims: [C.cloudVegan] }, "ideas", -10);
insert("creative_hypotheses", [h3a, h3b, h2a, h2b, ...h1, idea1, idea2]);
insert("hypothesis_decisions", [
  { ...org, hypothesis_id: h3a.id, decision: "approve", note: "Good fit with our voice." },
  { ...org, hypothesis_id: h3b.id, decision: "reject", note: "Unboxings don't sell for us." },
  { ...org, hypothesis_id: h2a.id, decision: "approve", note: "Scale the winner." },
  { ...org, hypothesis_id: idea1.id, decision: "approve", note: null },
]);

// ---------------------------------------------------------------- launch kit
const listing = (p: typeof P.dew, title: string, points: string[], desc: string, keywords: string[], cat: string) => ({
  title, selling_points: points, description: desc, search_keywords: keywords, category_suggestion: cat,
  image_shot_list: ["Product alone on a clean white background", "Texture swatch on the back of a hand", "Applying on cheek, natural light", "Ingredient call-outs on a simple card", "Size next to a hand for scale", "Routine order: serum, then cream"],
  launch_plan: [
    { when: "Day 1", action: "Publish the listing and send samples to 5 matched creators." },
    { when: "Days 2–4", action: "First 3 creator videos go live with the orange cart." },
    { when: "Day 5", action: "Plan an A/B test of the best-performing hook in Meravo." },
    { when: "Days 6–12", action: "Run the test. Don't edit the ad groups." },
    { when: "Day 14", action: "Upload results, pick a winner, brief the next creators." },
  ],
  compliance_notes: ["Describe how it feels, not medical results.", `Keep the size (${p.size}) in the title and the first image.`],
});
const L1 = id(), L2 = id();
const l1 = listing(P.dew, "Dew Drop Hydrating Serum, Fragrance-Free, Niacinamide + Hyaluronate, 30 ml",
  ["Fragrance-free daily hydration", "With sodium hyaluronate and 4% niacinamide", "Absorbs in under 30 seconds (in-house test, 20 people)", "Sits well under makeup"],
  "A lightweight serum for skin that feels tight by midday.\n\nIt's fragrance-free, with sodium hyaluronate and 4% niacinamide, and it sinks in fast. In our in-house test with 20 people, it absorbed in under 30 seconds.\n\nHow to use: one pump on clean skin, morning and night, before moisturiser. 30 ml.",
  ["hydrating serum", "niacinamide serum", "hyaluronic serum", "fragrance free serum", "dry skin serum", "serum under makeup"], "Beauty & Personal Care > Skincare > Serums & Essences");
const l2 = listing(P.cloud, "Cloud Barrier Cream with 3 Ceramides + Squalane, Vegan, Fragrance-Free, 50 ml",
  ["Three ceramides: NP, AP and EOP", "Vegan and fragrance-free", "Rich but non-greasy", "Morning and night"],
  "A rich, non-greasy moisturiser for dry, tight-feeling skin.\n\nMade with ceramides NP, AP and EOP plus squalane. Vegan and fragrance-free.\n\nHow to use: after serum, morning and night. 50 ml.",
  ["ceramide cream", "barrier cream", "vegan moisturizer", "fragrance free moisturizer", "dry skin cream"], "Beauty & Personal Care > Skincare > Moisturisers");
insert("listing_drafts", [
  { ...org, id: L1, product_id: P.dew.id, status: "completed", listing: l1, missing: [], guard_status: "ok", guard_findings: [], model: "claude-sonnet-5-5", cost_usd: 0.03, created_at: at(-14), completed_at: at(-14) },
  { ...org, id: L2, product_id: P.cloud.id, status: "completed", listing: l2, missing: [], guard_status: "ok", guard_findings: [], model: "claude-sonnet-5-5", cost_usd: 0.03, created_at: at(-2), completed_at: at(-2) },
]);
insert("listing_approvals", [{ ...org, draft_id: L1, final_title: l1.title, final_description: l1.description, final_points: l1.selling_points, note: "Live in Seller Center." }]);

// ---------------------------------------------------------------- creators for last week's approved brief
const creatorIds: Record<string, string> = {};
insert("brand_creators", CREATORS.map((c) => {
  creatorIds[c.handle] = id();
  return { ...org, id: creatorIds[c.handle], platform: "tiktok", handle: c.handle, display_name: c.name, followers: c.followers, verified: c.verified, is_seller: c.seller,
    bio: "Sample creator for the Meravo demo.", source: "manual", first_found_at: at(-30), refreshed_at: at(-7) };
}));
const SL = id();
insert("creator_shortlists", [{ ...org, id: SL, product_id: P.dew.id, hypothesis_id: h2a.id, status: "completed", candidates: CREATORS.length, matched: 6, created_at: at(-6), completed_at: at(-6) }]);
const tierOf = (f: number) => (f < 10000 ? "nano" : f < 100000 ? "micro" : f < 500000 ? "mid" : f < 1000000 ? "macro" : "mega");
const shortlist = [
  ["maya.skin.diary.demo", 88, ["3 of 4 videos open with a Calls out a problem hook (the idea's hook)", "Typical engagement 7.9%, 1.6× your library's typical video", "Already sells on TikTok Shop"]],
  ["skincare.sam.demo", 81, ["2 of 3 videos open with a Calls out a problem hook (the idea's hook)", "2 of 3 videos are Talking head (the idea's format)", "Already sells on TikTok Shop"]],
  ["dryskin.dan.demo", 74, ["3 of 3 videos open with a Calls out a problem hook (the idea's hook)", "Posts about serum", "Small account: cheaper, but less reach"]],
  ["lena.reviews.demo", 63, ["2 of 4 videos show a Applied on skin demo", "Typical engagement 5.1%, 1.0× your library's typical video"]],
  ["nora.grwm.demo", 57, ["3 of 3 videos show a Applied on skin demo", "Already sells on TikTok Shop"]],
  ["esthetician.priya.demo", 52, ["Labelled as esthetician", "Posts about serum", "Already sells on TikTok Shop"]],
] as const;
insert("creator_matches", shortlist.map(([h, score, reasons], i) => {
  const c = CREATORS.find((x) => x.handle === h)!;
  return { ...org, shortlist_id: SL, creator_id: creatorIds[h], rank: i + 1, score, tier: tierOf(c.followers), reasons: [...reasons], evidence_video_ids: [], median_er: 0.05 + (6 - i) * 0.005, videos: 3 };
}));
const msg = (name: string) => `Hi ${name.split(" ")[0]}! We love your dry-skin videos. Would you film one for Dew Drop Hydrating Serum? Open with "Dry by noon?", show one pump going on, and keep it about feel: fragrance-free and fast to sink in. We'll send a free bottle and pay a 15% commission through TikTok Shop. Interested?`;
insert("creator_outreach_approvals", ["maya.skin.diary.demo", "skincare.sam.demo"].map((h) => ({
  ...org, creator_id: creatorIds[h], product_id: P.dew.id, hypothesis_id: h2a.id, message: msg(CREATORS.find((c) => c.handle === h)!.name),
  brief: "Hook: Dry by noon? Watch this. Show one pump on skin. Only say: fragrance-free; absorbs in under 30 seconds (in-house test, 20 people). Tap the orange cart at the end.",
})));
const ev = (h: string, stage: string, note: string | null = null) => ({ ...org, creator_id: creatorIds[h], product_id: P.dew.id, hypothesis_id: h2a.id, stage, note });
for (const s of [
  ev("maya.skin.diary.demo", "found"), ev("maya.skin.diary.demo", "reviewed"), ev("maya.skin.diary.demo", "invited"), ev("maya.skin.diary.demo", "accepted"), ev("maya.skin.diary.demo", "sample_sent", "Tracking DEMO123"),
  ev("skincare.sam.demo", "found"), ev("skincare.sam.demo", "invited"),
  ev("dryskin.dan.demo", "found"), ev("lena.reviews.demo", "found"),
]) insert("creator_pipeline_events", [s]); // one at a time: the "invited" rule checks earlier rows

// ---------------------------------------------------------------- the finished A/B test (three weeks ago)
const EXP = id();
const code = experimentCode(EXP);
const start = day(-19), days = 10, daily = 50;
const idea: IdeaForPlan = { id: h3a.id, title: B_PROBLEM.title, hypothesis: B_PROBLEM.hypothesis, control: B_PROBLEM.control, hook_type: B_PROBLEM.hook_type, format: B_PROBLEM.format,
  demo_style: B_PROBLEM.demo_style, cta: B_PROBLEM.cta, example_hook_line: B_PROBLEM.hook, creative_outline: B_PROBLEM.outline, primary_metric: "gmv_per_1k_views" };
insert("experiments", [{ ...org, id: EXP, product_id: P.dew.id, hypothesis_id: h3a.id, baseline_rate: null, cpm_usd: 8, daily_budget_per_variant_usd: daily, days, start_date: start, target_lift: 0.2 }]);
update("experiments", EXP, {
  feasibility: planFeasibility({ metric: "gmv_per_1k_views", baselineRate: null, dailyBudgetPerVariantUsd: daily, days, cpmUsd: 8, targetLift: 0.2 }),
  variants: buildVariants(idea, P.dew.name, label), decision_rule: decisionRule("gmv_per_1k_views", days),
  setup_steps: setupSteps({ code, metric: "gmv_per_1k_views", dailyUsd: daily, days, startDate: start, productName: P.dew.name }),
});
insert("experiment_approvals", [{ ...org, experiment_id: EXP, accepted_risks: true }]);
const daily_rows: DailyRow[] = [];
for (let d = 0; d < days; d++) {
  for (const v of ["A", "B"] as const) {
    const spend = money(daily * (0.92 + rand() * 0.1));
    const impressions = Math.round((spend / 8) * 1000 * (0.9 + rand() * 0.2));
    const views = Math.round(impressions * 0.62);
    const clicks = Math.round(impressions * (v === "B" ? 0.0125 : 0.0098) * (0.85 + rand() * 0.3));
    const per1k = (v === "B" ? 41 : 29) * (0.8 + rand() * 0.4);
    const gmv = money((views / 1000) * per1k);
    daily_rows.push({ variant: v, day: day(-19 + d), spend, impressions, clicks, video_views: views, hook_views: Math.round(views * 0.4), engagements: Math.round(views * 0.05),
      add_to_carts: Math.round(clicks * 0.12), conversions: Math.round(gmv / 25), gmv });
  }
}
const EU = id(), RO = id();
insert("experiment_uploads", [{ ...org, id: EU, experiment_id: EXP, file_name: `${code}-ad-group-report.csv`, rows: daily_rows, unmatched: [], status: "completed", saved_rows: daily_rows.length, completed_at: at(-8) }]);
insert("experiment_daily_results", daily_rows.map((r) => ({ ...org, experiment_id: EXP, upload_id: EU, variant: r.variant, day: r.day, spend_usd: r.spend, impressions: r.impressions,
  clicks: r.clicks, video_views: r.video_views, hook_views: r.hook_views, engagements: r.engagements, add_to_carts: r.add_to_carts, conversions: r.conversions, gmv_usd: r.gmv })));
const readout = analyzeTest(daily_rows, { metric: "gmv_per_1k_views", days, startDate: start, maxSpendUsd: daily * days * 2 });
insert("experiment_readouts", [{ ...org, id: RO, experiment_id: EXP, upload_id: EU, verdict: readout.verdict, readout }]);
update("experiments", EXP, { status: "completed" });
insert("experiment_outcomes", [{ ...org, experiment_id: EXP, readout_id: RO, decision: "scale", note: "Clear winner. Brief more creators on the dry-by-noon hook." }]);

// ---------------------------------------------------------------- creative teardowns (illustrated frames)
const TD = demoTeardowns(
  vids.map((v) => ({ video_ref: v.ref, tiktok_id: v.ref, creator: v.creator, caption: v.caption, views: v.views, gmv_usd: v.gmv, product_id: v.productId, product: v.product, hook_type: v.arch.hook_type })),
  id, DEMO_ORG, at, rand,
);
insert("teardown_runs", [TD.run]);
insert("creative_teardowns", TD.rows);
insert("teardown_frames", TD.frames);
/** What each illustrated frame should show; scripts/render-demo-frames.mjs draws them into public/demo/teardown/. */
export const FRAME_SPECS = TD.specs;

export const SEED = { org_id: DEMO_ORG, org_name: DEMO_NAME, base_date: BASE, verdict: readout.verdict, lift: readout.relativeLift, steps };

if (process.argv[1]?.endsWith("build-demo-seed.ts")) {
  if (process.argv.includes("--frames")) {
    process.stdout.write(JSON.stringify(FRAME_SPECS));
  } else if (process.argv.includes("--sql")) {
    const body = JSON.stringify(steps);
    if (body.includes("$seed$")) throw new Error("delimiter clash");
    process.stdout.write(`-- Demo Beauty Co. sample data (generated by scripts/build-demo-seed.ts --sql; do not edit by hand).
-- Stored only; public.reset_demo() turns it into rows. Dates move forward in whole weeks from base_date.
insert into private.demo_seed (id, org_id, org_name, base_date, steps)
values (1, '${DEMO_ORG}', '${DEMO_NAME}', '${BASE}', $seed$${body}$seed$::jsonb)
on conflict (id) do update set org_id = excluded.org_id, org_name = excluded.org_name, base_date = excluded.base_date, steps = excluded.steps;
`);
  } else {
    process.stdout.write(JSON.stringify(SEED));
  }
}
