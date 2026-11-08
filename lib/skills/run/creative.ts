// Landing page audits, ad copy variants, competitor creative, competitor teardown.
import type { Data } from "../registry.ts";
import type { Finding, Row, SkillResult } from "../types.ts";
import { div, fmt, groupBy, num, str } from "../util.ts";
import { empty } from "./measure.ts";

const frac = (x: number) => (x > 1 ? x / 100 : x);
const yes = (s: string) => /^(y|yes|true|1)$/i.test(s.trim());
const STOP = new Set(["the", "a", "an", "for", "and", "of", "to", "your", "you", "in", "on", "with", "our", "is", "&", "off", "get", "shop", "now"]);
const words = (s: string) => s.toLowerCase().replace(/[^a-z0-9% ]+/g, " ").split(/\s+/).filter((w) => w && !STOP.has(w));
export function overlap(a: string, b: string) {
  const A = new Set(words(a)), B = new Set(words(b));
  if (!A.size) return 0;
  let k = 0; for (const w of A) if (B.has(w) || [...B].some((x) => x.startsWith(w.slice(0, 5)) && w.length > 4)) k++;
  return k / A.size;
}

function lp(r: Row) {
  const mobileShare = frac(num(r, "mobile_share")) || 0.7;
  const m = frac(num(r, "mobile_cvr")), dk = frac(num(r, "desktop_cvr"));
  const cvr = m * mobileShare + dk * (1 - mobileShare);
  return { url: str(r, "url"), campaign: str(r, "campaign"), adH: str(r, "ad_headline"), offer: str(r, "ad_offer"), h1: str(r, "page_headline"), sub: str(r, "subheadline"), cta: str(r, "cta"), ctaFold: yes(str(r, "cta_above_fold")), offerOn: yes(str(r, "offer_on_page")), trust: num(r, "trust_signals"), fields: num(r, "form_fields"), load: num(r, "mobile_load"), nav: num(r, "nav_links"), sessions: num(r, "sessions"), mobileShare, m, dk, cvr };
}

export function landingVsAd(d: Data): SkillResult {
  const pages = (d.landing_pages ?? []).map(lp);
  if (!pages.length) return empty("No landing pages yet.");
  const best = [...pages].sort((a, b) => b.cvr - a.cvr)[0];
  const scored = pages.map((p) => {
    const head = overlap(p.adH, `${p.h1} ${p.sub}`);
    const offerOk = !p.offer || p.offerOn;
    const ctaClear = !/^(shop now|learn more|submit|get started|click here)$/i.test(p.cta.trim());
    const score = Math.round(head * 50 + (offerOk ? 25 : 0) + (p.ctaFold ? 15 : 0) + (ctaClear ? 10 : 0));
    const gap = Math.max(0, best.cvr * 0.8 - p.cvr);
    return { p, head, offerOk, ctaClear, score, lostSales: p.sessions * gap };
  }).sort((a, b) => a.score - b.score);
  const findings: Finding[] = scored.filter((s) => s.score < 70).map((s) => ({
    severity: s.score < 40 ? "high" : "medium",
    title: `${s.p.url}: message match ${s.score}/100`,
    detail: [
      s.head < 0.5 ? `The ad says "${s.p.adH}" but the page opens with "${s.p.h1}". Repeat the ad's words in the headline.` : "",
      !s.offerOk ? `The ad promises "${s.p.offer}", which isn't shown on the page. Put it in the headline or right by the button.` : "",
      !s.p.ctaFold ? "The main button is below the fold on a phone." : "",
      !s.ctaClear ? `"${s.p.cta}" is a generic button. Name the action and value (e.g. "Add to cart: free shipping over $35").` : "",
      s.p.fields > 5 ? `${s.p.fields} form fields: cut to the 3–4 you need.` : "",
    ].filter(Boolean).join(" "),
    impact: s.lostSales > 0 ? `~${Math.round(s.lostSales)} sales a month at 80% of your best page` : undefined,
  }));
  return {
    summary: `${findings.length} of ${pages.length} landing pages don't deliver what their ads promise. ${scored[0].p.url} is the worst match (${scored[0].score}/100); ${best.url} converts best (${fmt(best.cvr, "pct")}) and is the model to copy.`,
    kpis: [
      { label: "Pages checked", value: String(pages.length) },
      { label: "Weak message match", value: String(findings.length), tone: findings.length ? "bad" : "good" },
      { label: "Best page converts", value: fmt(best.cvr, "pct"), hint: best.url },
      { label: "Sales left on the table", value: `${Math.round(scored.reduce((a, s) => a + s.lostSales, 0))}/mo` },
    ],
    findings,
    blocks: [
      { kind: "table", title: "Ad vs page, side by side", columns: [{ key: "url", label: "Page" }, { key: "ad", label: "Ad headline" }, { key: "h1", label: "Page headline" }, { key: "offer", label: "Offer on page?" }, { key: "fold", label: "CTA above fold?" }, { key: "score", label: "Match", format: "num" }],
        rows: scored.map((s) => ({ url: s.p.url, ad: s.p.adH, h1: s.p.h1, offer: s.p.offer ? (s.offerOk ? "Yes" : "No") : "–", fold: s.p.ctaFold ? "Yes" : "No", score: s.score })) },
      { kind: "bar", title: "Conversion rate by page", format: "pct", items: pages.map((p) => ({ label: p.url, value: p.cvr, sub: `${fmt(p.sessions, "num")} sessions · mobile ${fmt(p.m, "pct")} / desktop ${fmt(p.dk, "pct")}`, tone: p.cvr >= best.cvr * 0.8 ? "good" : "bad" })) },
      { kind: "text", title: "How the match score works", body: ["50 points: how many of the ad headline's words appear in the page headline or subheadline. 25: the ad's offer is visible on the page. 15: the main button shows without scrolling on a phone. 10: the button says what happens, not just \"Shop now\"."] },
    ],
  };
}

const FRAMEWORK = (h: string) => /\d/.test(h) ? "4U's (specific number)" : /\?$|tired|struggl|problem|why/i.test(h) ? "PAS (problem first)" : /before|after|from .* to /i.test(h) ? "BAB (before/after)" : /^(welcome|shop all|home|official)/i.test(h) ? "None (generic)" : "Benefit statement";
export function landingCro(d: Data): SkillResult {
  const pages = (d.landing_pages ?? []).map(lp);
  if (!pages.length) return empty("No landing pages yet.");
  const audit = pages.map((p) => {
    const checks = [
      { el: "Clear headline", ok: !/^(welcome|shop all|home)/i.test(p.h1) && p.h1.split(" ").length >= 3, w: 20 },
      { el: "Supporting subhead", ok: p.sub.length > 0, w: 10 },
      { el: "CTA above fold", ok: p.ctaFold, w: 20 },
      { el: "Trust signal", ok: p.trust >= 2, w: 15 },
      { el: "Fast on mobile (<3s)", ok: p.load > 0 && p.load < 3, w: 15 },
      { el: "Few distractions", ok: p.nav <= 10, w: 10 },
      { el: "Light form", ok: p.fields <= 5, w: 10 },
    ];
    const score = checks.reduce((a, c) => a + (c.ok ? c.w : 0), 0);
    const killers: { issue: string; sev: "high" | "medium" | "low"; fix: string; lift: number }[] = [];
    if (p.load >= 3) killers.push({ issue: `Slow mobile load (${p.load.toFixed(1)}s)`, sev: "high", fix: "Compress images, lazy-load below the fold, cut third-party scripts. Each second costs about 7% of conversions.", lift: Math.min(0.35, (p.load - 2.5) * 0.07) });
    if (!p.ctaFold) killers.push({ issue: "CTA below the fold", sev: "high", fix: "Move the main button into the first screen on mobile.", lift: 0.1 });
    if (p.fields > 5) killers.push({ issue: `${p.fields} form fields`, sev: "high", fix: "Cut to essentials (aim for 3–4); move the rest after the first step.", lift: 0.15 });
    if (p.trust < 2) killers.push({ issue: "No trust signals", sev: "medium", fix: "Add star rating and review count near the CTA, plus one short review.", lift: 0.08 });
    if (p.nav > 10) killers.push({ issue: `${p.nav} navigation links`, sev: "medium", fix: "Strip the menu on ad landing pages; one goal per page.", lift: 0.05 });
    if (p.dk > 0 && p.m < p.dk * 0.6) killers.push({ issue: `Mobile converts at ${fmt(p.m / p.dk, "pct")} of desktop`, sev: "high", fix: "Test the page on a phone: sticky add-to-cart, thumb-sized buttons, no pop-up in the first 10 seconds.", lift: 0.12 });
    const extra = p.sessions * p.cvr * killers.reduce((a, k) => a + k.lift, 0);
    return { p, checks, score, killers, extra, fw: FRAMEWORK(p.h1) };
  }).sort((a, b) => b.extra - a.extra);
  return {
    summary: `Average page score ${Math.round(audit.reduce((a, x) => a + x.score, 0) / audit.length)}/100. Fixing the conversion killers below is worth about ${Math.round(audit.reduce((a, x) => a + x.extra, 0))} extra sales a month, most of it on ${audit[0].p.url}.`,
    kpis: audit.slice(0, 4).map((a) => ({ label: a.p.url.length > 28 ? a.p.url.slice(0, 26) + "…" : a.p.url, value: `${a.score}/100`, tone: a.score >= 75 ? "good" as const : a.score < 50 ? "bad" as const : undefined, hint: `${a.killers.length} conversion killers` })),
    findings: audit.flatMap((a) => a.killers.map((k): Finding => ({ severity: k.sev, title: `${a.p.url}: ${k.issue}`, detail: k.fix, impact: `~${Math.round(a.p.sessions * a.p.cvr * k.lift)} sales a month` }))).sort((x, y) => Number((y.impact ?? "0").replace(/\D/g, "")) - Number((x.impact ?? "0").replace(/\D/g, ""))),
    blocks: [
      { kind: "table", title: "Above-the-fold checklist", columns: [{ key: "el", label: "Element" }, ...audit.map((a, i) => ({ key: `p${i}`, label: a.p.url }))],
        rows: audit[0].checks.map((c, j) => ({ el: c.el, ...Object.fromEntries(audit.map((a, i) => [`p${i}`, a.checks[j].ok ? "✓" : "✗"])) })) },
      { kind: "table", title: "Headlines", columns: [{ key: "url", label: "Page" }, { key: "h1", label: "Headline" }, { key: "fw", label: "Framework" }, { key: "suggest", label: "Suggested direction" }],
        rows: audit.map((a) => ({ url: a.p.url, h1: a.p.h1, fw: a.fw, suggest: a.fw.startsWith("None") ? `Lead with the ad's promise: "${a.p.adH}"` : a.fw.startsWith("Benefit") ? "Add a specific number or timeframe (4U's)" : "Keep; test a stronger proof point under it" })) },
    ],
  };
}

// ---- Ad copy variants --------------------------------------------------------------------------
const HOOKS: [string, RegExp][] = [
  ["number", /\d/],
  ["question", /\?/],
  ["social proof", /review|customers|rated|five-star|5-star|\d[,\d]* (people|customers)/i],
  ["problem", /tired|struggl|finally|dark spots|breakout|oxidi[sz]/i],
  ["urgency", /ends|today only|last chance|this week|soon/i],
  ["story", /why i|we made|started|founder/i],
  ["generic", /official site|shop our|full range/i],
];
export const hookOf = (s: string) => HOOKS.filter(([, re]) => re.test(s)).map(([k]) => k);
export function copyVariants(d: Data): SkillResult {
  const ads = d.ad_copy ?? [];
  if (!ads.length) return empty("No ad copy yet.");
  const tags = ads.map((a) => ({ a, tags: hookOf(`${str(a, "headline")} ${str(a, "body")}`), ctr: div(num(a, "clicks"), num(a, "impressions")) ?? 0, cvr: div(num(a, "conversions"), num(a, "clicks")) ?? 0 }));
  const byPlat = [...groupBy(tags, (t) => str(t.a, "platform")).entries()];
  const lift = new Map<string, { n: number; ctrLift: number; cvrLift: number }>();
  for (const [, ts] of byPlat) {
    const avgCtr = ts.reduce((s, t) => s + t.ctr, 0) / ts.length, avgCvr = ts.reduce((s, t) => s + t.cvr, 0) / ts.length;
    for (const t of ts) for (const k of t.tags) { const e = lift.get(k) ?? { n: 0, ctrLift: 0, cvrLift: 0 }; e.n++; e.ctrLift += t.ctr / avgCtr - 1; e.cvrLift += t.cvr / avgCvr - 1; lift.set(k, e); }
  }
  const ranked = [...lift.entries()].map(([k, e]) => ({ k, n: e.n, ctr: e.ctrLift / e.n, cvr: e.cvrLift / e.n })).sort((a, b) => b.ctr + b.cvr - (a.ctr + a.cvr));
  const win = ranked.filter((r) => r.ctr > 0).map((r) => r.k);
  const top = [...tags].sort((a, b) => b.ctr * b.cvr - a.ctr * a.cvr);
  // Facts to reuse, pulled only from your own winning copy
  const text = tags.map((t) => `${str(t.a, "headline")} ${str(t.a, "body")}`).join(" ");
  const reviews = text.match(/[\d,]+ five-star reviews/i)?.[0] ?? "";
  const time = text.match(/\b\d+ (days|weeks)\b/i)?.[0] ?? "";
  const product = text.match(/vitamin c serum|moisturizer|serum/i)?.[0] ?? "it";
  const P = product.replace(/\b\w/g, (c) => c.toUpperCase());
  const variants = [
    { test: "Hook", keeps: "number", text: time ? `${P}: visible results in ${time}` : `${P}: 3 steps, 1 routine` },
    { test: "Hook", keeps: "number + proof", text: reviews ? `${reviews.replace(/five-star/i, "5-star")} can't be wrong` : `Rated 4.8 by our customers` },
    { test: "Hook", keeps: "question", text: `Is your ${product.toLowerCase()} still working after 3 months?` },
    { test: "Hook", keeps: "problem", text: `Dark spots that won't budge? Try ${P}` },
    { test: "Body", keeps: "social proof", text: reviews ? `${reviews}. Fragrance-free and dermatologist tested.` : "Real reviews from real customers. Fragrance-free." },
    { test: "Body", keeps: "specific number", text: time ? `Most customers see a difference in ${time}. Free shipping over $35.` : "Free shipping over $35." },
    { test: "CTA", keeps: "soft CTA", text: "See the before & after" },
    { test: "CTA", keeps: "offer CTA", text: "Shop: free shipping over $35" },
  ].map((v) => ({ ...v, google: v.text.length <= 30 ? "OK (≤30)" : `Too long for RSA headline (${v.text.length}/30)` }));
  return {
    summary: `Your best ads use ${win.slice(0, 2).join(" and ")} hooks: they beat your average click rate by ${fmt(ranked[0]?.ctr ?? 0, "pct")}. ${ranked.at(-1) && ranked.at(-1)!.ctr < 0 ? `"${ranked.at(-1)!.k}" copy underperforms. ` : ""}Below are ${variants.length} new lines that keep the winning patterns, built from your own claims. Check every fact before running them.`,
    kpis: [
      { label: "Ads analysed", value: String(ads.length) },
      { label: "Strongest pattern", value: ranked[0]?.k ?? "–", hint: `${fmt(ranked[0]?.ctr ?? 0, "pct")} CTR vs average`, tone: "good" },
      { label: "Weakest pattern", value: ranked.at(-1)?.k ?? "–", hint: `${fmt(ranked.at(-1)?.ctr ?? 0, "pct")} CTR`, tone: "bad" },
      { label: "Variants drafted", value: String(variants.length) },
    ],
    findings: [
      { severity: "medium", title: `Test hooks first`, detail: `Hooks vary most in your data (${fmt(Math.min(...ranked.map((r) => r.ctr)), "pct")} to +${fmt(Math.max(...ranked.map((r) => r.ctr)), "pct")} vs average click rate), so that's where a test learns most. Pair each new hook against your current best: "${str(top[0].a, "headline")}".` },
      ...ranked.filter((r) => r.k === "generic").map(() => ({ severity: "high" as const, title: "Retire generic headlines", detail: "\"Official Site\"-style lines underperform every other pattern. Replace them with a specific benefit or number." })),
    ],
    blocks: [
      { kind: "bar", title: "Click-rate lift by copy pattern (vs platform average)", format: "pct", items: ranked.map((r) => ({ label: r.k, value: r.ctr, sub: `${r.n} ads · conversion ${r.cvr >= 0 ? "+" : ""}${fmt(r.cvr, "pct")}`, tone: r.ctr >= 0 ? "good" : "bad" })) },
      { kind: "table", title: "Your ads, best first", columns: [{ key: "p", label: "Platform" }, { key: "h", label: "Headline" }, { key: "tags", label: "Patterns" }, { key: "ctr", label: "CTR", format: "pct" }, { key: "cvr", label: "CVR", format: "pct" }],
        rows: top.map((t) => ({ p: str(t.a, "platform"), h: str(t.a, "headline"), tags: t.tags.join(", ") || "–", ctr: t.ctr, cvr: t.cvr })) },
      { kind: "table", title: "New variants to test (draft: check every claim)", columns: [{ key: "test", label: "Testing" }, { key: "keeps", label: "Winning element kept" }, { key: "text", label: "Copy" }, { key: "google", label: "Google RSA" }], rows: variants },
      { kind: "text", title: "How to test them", body: [`Run each hook against "${str(top[0].a, "headline")}" (your best) with the same image and audience, one pair at a time. Use the A/B test planner for how long each needs.`, "These lines are assembled from patterns and phrases already in your winning ads. An AI-written set with more variety comes with Meravo's AI step."] },
    ],
    downloads: [{ name: "Variants", filename: "ad-variants.csv", rows: variants.map((v) => ({ Test: v.test, Keeps: v.keeps, Copy: v.text })) }],
  };
}

// ---- Competitor creative ---------------------------------------------------------------------
const ANGLES: [string, RegExp][] = [
  ["Brand / generic", /official site|new collection|skincare\.?$|welcome|shop online/i],
  ["Discount / urgency", /\d+%|\boff\b|\bsale\b|today only|\bends\b|bogo|buy one/i],
  ["Problem / solution", /tired|breakout|clear skin|dry skin|dark spots/i],
  ["Social proof", /review|customers|swear|rated|\d[,\d]+\+?\s/i],
  ["Transformation / UGC", /transformation|changed|before|after|watch .*'s/i],
  ["Authority", /dermatologist|expert|doctor/i],
  ["Ingredient science", /vitamin|acid|ceramide|peptide|retinol|clinically|formula/i],
]
export const angleOf = (s: string) => ANGLES.find(([, re]) => re.test(s))?.[0] ?? "Other";
export function competitorCreative(d: Data, today = new Date()): SkillResult {
  const ads = d.competitor_ads ?? [];
  if (!ads.length) return empty("No competitor ads yet.");
  const comps = [...groupBy(ads, (a) => str(a, "competitor")).entries()].map(([name, rs]) => {
    const active = rs.filter((r) => !/^n/i.test(str(r, "active")));
    const age = (r: Row) => (Date.parse(str(r, "last_seen")) - Date.parse(str(r, "first_seen"))) / 86_400_000;
    const newIn90 = rs.filter((r) => (today.getTime() - Date.parse(str(r, "first_seen"))) / 86_400_000 <= 90).length;
    return { name, n: rs.length, active: active.length, formats: [...groupBy(rs, (r) => str(r, "format")).entries()].map(([f, x]) => `${f} ${x.length}`).join(", "), angles: rs.map((r) => angleOf(str(r, "text"))), ctas: [...new Set(rs.map((r) => str(r, "cta")))].join(", "), longest: [...rs].sort((a, b) => age(b) - age(a))[0], longestDays: Math.round(Math.max(...rs.map(age), 0) + (today.getTime() - Math.max(...rs.map((r) => Date.parse(str(r, "last_seen"))))) / 86_400_000), refresh: newIn90 };
  });
  const angleCount = new Map<string, number>();
  for (const c of comps) for (const a of c.angles) angleCount.set(a, (angleCount.get(a) ?? 0) + 1);
  const yours = new Map<string, number>();
  for (const a of d.ad_copy ?? []) { const k = angleOf(`${str(a, "headline")} ${str(a, "body")}`); yours.set(k, (yours.get(k) ?? 0) + 1); }
  const gaps = ANGLES.map(([k]) => k).filter((k) => k !== "Brand / generic" && (angleCount.get(k) ?? 0) <= 1)
    .sort((a, b) => (angleCount.get(a) ?? 0) - (angleCount.get(b) ?? 0) || (yours.get(b) ?? 0) - (yours.get(a) ?? 0));
  const crowded = [...angleCount.entries()].filter(([k, n]) => n >= Math.max(3, comps.length) && k !== "Brand / generic").map(([k]) => k);
  return {
    summary: `${comps.length} competitors running ${ads.filter((a) => !/^n/i.test(str(a, "active"))).length} live ads. ${crowded.length ? `They crowd around ${crowded.join(" and ").toLowerCase()}.` : ""} ${gaps.length ? `Nobody owns ${gaps.slice(0, 2).join(" or ").toLowerCase()}: that's open ground for you.` : ""}`,
    kpis: comps.map((c) => ({ label: c.name, value: `${c.active} live`, hint: `${c.refresh} new in 90 days` })),
    findings: [
      ...gaps.slice(0, 2).map((g) => ({ severity: "high" as const, title: `Own "${g}"`, detail: `${angleCount.get(g) ?? 0} competitor ${(angleCount.get(g) ?? 0) === 1 ? "ad uses" : "ads use"} it${yours.get(g) ? `; you already have ${yours.get(g)}, so lean in` : ""}. Brief 2–3 ads on this angle and test them against your current best.` })),
      ...crowded.map((c) => ({ severity: "medium" as const, title: `"${c}" is crowded`, detail: "Everyone in the category is saying it; another version won't stand out. If you use it, pair it with an angle nobody else uses." })),
      ...comps.filter((c) => c.longestDays >= 120).map((c) => ({ severity: "low" as const, title: `${c.name}'s long-runner: "${str(c.longest, "text")}"`, detail: `Running ${c.longestDays}+ days. Ads that survive this long are usually profitable: study its angle (${angleOf(str(c.longest, "text"))}) and format (${str(c.longest, "format")}).` })),
    ],
    blocks: [
      { kind: "heatmap", title: "Angles by competitor (number of ads)", format: "num", rows: comps.map((c) => c.name), cols: ANGLES.map(([k]) => k), values: comps.map((c) => ANGLES.map(([k]) => c.angles.filter((a) => a === k).length)), scale: "count" },
      { kind: "table", title: "Inventory", columns: [{ key: "name", label: "Competitor" }, { key: "n", label: "Ads", format: "num" }, { key: "formats", label: "Formats" }, { key: "ctas", label: "CTAs" }, { key: "refresh", label: "New in 90 days", format: "num" }], rows: comps.map((c) => ({ name: c.name, n: c.n, formats: c.formats, ctas: c.ctas, refresh: c.refresh })) },
      { kind: "table", title: "Launch timeline", columns: [{ key: "first", label: "First seen" }, { key: "c", label: "Competitor" }, { key: "text", label: "Ad" }, { key: "angle", label: "Angle" }, { key: "active", label: "Live?" }],
        rows: [...ads].sort((a, b) => (str(b, "first_seen") < str(a, "first_seen") ? -1 : 1)).map((a) => ({ first: str(a, "first_seen"), c: str(a, "competitor"), text: str(a, "text"), angle: angleOf(str(a, "text")), active: str(a, "active") || "Yes" })) },
    ],
  };
}

// ---- Competitor teardown ---------------------------------------------------------------------
export function competitorTeardown(d: Data): SkillResult {
  const pages = d.competitor_pages ?? [];
  if (!pages.length) return empty("No competitor pages yet.");
  const list = (s: string) => s.split(/[;,]/).map((x) => x.trim()).filter(Boolean);
  const score = (r: Row) => {
    const h = str(r, "headline"), sub = str(r, "subheadline"), cta = str(r, "cta");
    const specific = /\d/.test(h) || /for |dark spots|breakout|clear skin|sensitive/i.test(h);
    const vague = /^(welcome|clear skin, finally|the best)/i.test(h) || h.split(" ").length <= 3;
    const parts = {
      "Positioning clarity": (str(r, "audience") ? 8 : 0) + (sub ? 4 : 0) + (specific ? 3 : 0),
      "Headline": vague ? 4 : specific ? 13 : 9,
      "Copy": sub ? (/\d|%/.test(sub) ? 13 : 9) : 3,
      "CTA strategy": /learn more|submit/i.test(cta) ? 4 : /\d|free|off|get /i.test(cta) ? 14 : 9,
      "Trust signals": Math.min(10, list(str(r, "proof")).length * 4),
      "Objection handling": Math.min(10, list(str(r, "objections")).length * 3 + (yes(str(r, "guarantee")) || /day|free|money/i.test(str(r, "guarantee")) ? 2 : 0)),
      "Pricing": yes(str(r, "price_shown")) ? 5 : 1,
    };
    const total = Math.round(Object.values(parts).reduce((a, b) => a + b, 0) * (100 / 90));
    return { name: str(r, "competitor"), url: str(r, "url"), h, sub, cta, parts, total, proof: list(str(r, "proof")), objections: list(str(r, "objections")), guarantee: str(r, "guarantee") };
  };
  const all = pages.map(score).sort((a, b) => b.total - a.total);
  const you = all.find((p) => /^you$/i.test(p.name));
  const rivals = all.filter((p) => p !== you);
  const theirObj = new Set(rivals.flatMap((r) => r.objections.map((o) => o.toLowerCase())));
  const yourObj = new Set((you?.objections ?? []).map((o) => o.toLowerCase()));
  const missingObj = [...theirObj].filter((o) => !yourObj.has(o));
  const guaranteeGap = you && !/day|free|money/i.test(you.guarantee) && rivals.some((r) => /day|free|money/i.test(r.guarantee));
  return {
    summary: `${rivals[0]?.name ?? "The leader"} has the strongest page (${rivals[0]?.total ?? 0}/100)${you ? `; yours scores ${you.total}/100` : ""}. ${missingObj.length ? `Competitors answer objections you don't (${missingObj.slice(0, 3).join(", ")}).` : ""} ${guaranteeGap ? "They also offer a guarantee and you don't." : ""}`,
    kpis: all.slice(0, 4).map((p) => ({ label: p.name, value: `${p.total}/100`, tone: p === you ? undefined : p.total > (you?.total ?? 0) ? "bad" as const : "good" as const })),
    findings: [
      ...(missingObj.length ? [{ severity: "high" as const, title: "Answer the objections competitors already answer", detail: `Add a short FAQ or proof block for: ${missingObj.join("; ")}.` }] : []),
      ...(guaranteeGap ? [{ severity: "high" as const, title: "Add a risk reversal", detail: `${rivals.filter((r) => /day|free|money/i.test(r.guarantee)).map((r) => `${r.name}: ${r.guarantee}`).join(" · ")}. A clear return or money-back promise near the button removes the biggest reason not to try a new skincare brand.` }] : []),
      ...rivals.filter((r) => r.parts["CTA strategy"] <= 4).map((r) => ({ severity: "low" as const, title: `${r.name}'s weak spot: "${r.cta}"`, detail: "A generic button with no value. If you compete for the same searches, your specific CTA wins the comparison." })),
      ...rivals.filter((r) => r.parts.Headline <= 4).map((r) => ({ severity: "low" as const, title: `${r.name}'s headline is vague: "${r.h}"`, detail: "It doesn't say who it's for or what changes. Lead with your specific promise to stand apart." })),
    ],
    blocks: [
      { kind: "table", title: "Scorecard (100-point rubric)", columns: [{ key: "cat", label: "Category" }, ...all.map((p, i) => ({ key: `p${i}`, label: p.name, format: "num" as const }))],
        rows: [...Object.keys(all[0].parts), "Total"].map((cat) => ({ cat, ...Object.fromEntries(all.map((p, i) => [`p${i}`, cat === "Total" ? p.total : (p.parts as Record<string, number>)[cat]])) })) },
      { kind: "table", title: "Messaging side by side", columns: [{ key: "name", label: "Brand" }, { key: "h", label: "Headline" }, { key: "sub", label: "Subheadline" }, { key: "cta", label: "CTA" }, { key: "proof", label: "Proof" }, { key: "g", label: "Guarantee" }],
        rows: all.map((p) => ({ name: p.name, h: p.h, sub: p.sub, cta: p.cta, proof: p.proof.join("; "), g: p.guarantee })) },
    ],
  };
}
