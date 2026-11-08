// AI visibility: audit, brand answer monitoring, citation gaps.
import type { Data } from "../registry.ts";
import type { Finding, Row, SkillResult } from "../types.ts";
import { div, fmt, groupBy, str } from "../util.ts";
import { empty } from "./measure.ts";

export function inputs(d: Data) {
  const m = new Map<string, string>();
  for (const r of d.brand_inputs ?? []) m.set(str(r, "field").trim().toLowerCase(), str(r, "value").trim());
  const get = (k: string) => m.get(k.toLowerCase()) ?? "";
  const list = (k: string) => get(k).split(/;/).map((x) => x.trim()).filter(Boolean);
  const facts = [...m.entries()].filter(([k]) => k.startsWith("fact:")).map(([k, v]) => ({ k: k.slice(5).trim(), v }));
  return { get, list, facts };
}
const brandsOf = (r: Row) => str(r, "brands").split(";").map((x) => x.trim()).filter(Boolean);
const citesOf = (r: Row) => str(r, "cited").split(";").map((x) => x.trim()).filter(Boolean);
const domainOf = (u: string) => u.replace(/^https?:\/\//, "").replace(/^www\./, "").split("/")[0];
const latestRun = (rows: Row[]) => rows.map((r) => str(r, "run_date")).sort().at(-1) ?? "";

function guessBrand(d: Data, rows: Row[]) {
  const b = inputs(d).get("Brand");
  if (b) return b;
  const counts = new Map<string, number>();
  for (const r of rows) brandsOf(r).forEach((x) => counts.set(x, (counts.get(x) ?? 0) + 1));
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "";
}

export function promptPanel(d: Data) {
  const I = inputs(d);
  const brand = I.get("Brand") || "your brand", product = I.get("Hero product") || "your product";
  const comps = I.list("Competitors"), concerns = I.list("Skin concerns"), types = I.list("Skin types");
  const cat = product.toLowerCase();
  return [
    ...concerns.slice(0, 4).map((c) => [`best ${cat} for ${c.toLowerCase()}`, "best-for"]),
    ...types.slice(0, 3).map((t) => [`best ${cat} for ${t.toLowerCase()} skin`, "best-for"]),
    [`what ${cat} do dermatologists recommend`, "category"], [`most effective ${cat} under $50`, "category"], [`clean ${I.get("Category").toLowerCase() || "skincare"} brands`, "category"],
    ...concerns.slice(0, 3).map((c) => [`how do I treat ${c.toLowerCase()}`, "problem"]),
    ...comps.map((c) => [`${brand} vs ${c}`, "comparison"]), ...comps.slice(0, 2).map((c) => [`alternatives to ${c}`, "comparison"]),
    [`what is ${brand}`, "brand"], [`${brand} ${cat} review`, "brand"], [`${brand} price`, "brand"], [`is ${brand} good for sensitive skin`, "brand"], [`${brand} alternatives`, "brand"],
  ] as [string, string][];
}

export function aiVisibility(d: Data): SkillResult {
  const all = d.ai_answers ?? [];
  if (!all.length) return { ...empty("No AI answers recorded yet. Run the prompt panel below in each assistant and upload the results."), blocks: [{ kind: "table", title: "Prompt panel to run", columns: [{ key: "p", label: "Prompt" }, { key: "t", label: "Type" }], rows: promptPanel(d).map(([p, t]) => ({ p, t })) }] };
  const run = latestRun(all);
  const rows = all.filter((r) => str(r, "run_date") === run);
  const brand = guessBrand(d, rows);
  const comps = inputs(d).list("Competitors").length ? inputs(d).list("Competitors") : [...new Set(rows.flatMap(brandsOf))].filter((b) => b !== brand);
  const names = [brand, ...comps];
  const nonBrand = rows.filter((r) => str(r, "prompt_type") !== "brand" && !str(r, "prompt").toLowerCase().includes(brand.toLowerCase()));
  const rate = (rs: Row[], b: string) => div(rs.filter((r) => brandsOf(r).includes(b)).length, rs.length) ?? 0;
  const pos = (rs: Row[], b: string) => { const p = rs.map((r) => brandsOf(r).indexOf(b)).filter((i) => i >= 0); return p.length ? p.reduce((a, x) => a + x + 1, 0) / p.length : null; };
  const assistants = [...new Set(rows.map((r) => str(r, "assistant")))];
  const types = [...new Set(nonBrand.map((r) => str(r, "prompt_type") || "other"))];
  const missing = [...groupBy(nonBrand, (r) => str(r, "prompt")).entries()].map(([p, rs]) => ({ p, you: rate(rs, brand), best: Math.max(...comps.map((c) => rate(rs, c))), who: comps.sort((a, b) => rate(rs, b) - rate(rs, a))[0] })).filter((x) => x.best - x.you >= 0.4).sort((a, b) => b.best - b.you - (a.best - a.you));
  const compCites = new Map<string, number>();
  for (const r of nonBrand) if (!brandsOf(r).includes(brand) && brandsOf(r).some((b) => comps.includes(b))) for (const c of citesOf(r)) compCites.set(c, (compCites.get(c) ?? 0) + 1);
  const topCites = [...compCites.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);
  const sentiment = rows.filter((r) => brandsOf(r).includes(brand) && str(r, "sentiment"));
  return {
    summary: `In category questions (not ones that name you), AI assistants mention ${brand} in ${fmt(rate(nonBrand, brand), "pct")} of answers vs ${fmt(Math.max(...comps.map((c) => rate(nonBrand, c))), "pct")} for ${comps.sort((a, b) => rate(nonBrand, b) - rate(nonBrand, a))[0]}. ${missing.length ? `The biggest gaps: ${missing.slice(0, 2).map((m) => `"${m.p}"`).join(" and ")}.` : ""} Their mentions trace back mostly to ${topCites.slice(0, 2).map(([c]) => domainOf(c)).join(" and ") || "a few sources"}.`,
    kpis: [
      { label: `${brand} mention rate`, value: fmt(rate(nonBrand, brand), "pct"), hint: "Category questions only", tone: rate(nonBrand, brand) < Math.max(...comps.map((c) => rate(nonBrand, c))) ? "bad" : "good" },
      ...comps.slice(0, 2).map((c) => ({ label: `${c} mention rate`, value: fmt(rate(nonBrand, c), "pct") })),
      { label: "Positive when mentioned", value: fmt(div(sentiment.filter((r) => /pos/i.test(str(r, "sentiment"))).length, sentiment.length), "pct") },
    ],
    findings: [
      ...missing.slice(0, 4).map((m): Finding => ({ severity: m.you === 0 ? "high" : "medium", title: `Missing from "${m.p}"`, detail: `${m.who} appears in ${fmt(m.best, "pct")} of answers; you in ${fmt(m.you, "pct")}. See Citation gaps for the sources to get into.` })),
      ...topCites.slice(0, 3).map(([c, n]): Finding => ({ severity: "medium", title: `Get onto ${domainOf(c)}`, detail: `Cited ${n} times in answers that name a competitor but not you (${c}).` })),
    ].sort((a, b) => ["high", "medium", "low"].indexOf(a.severity) - ["high", "medium", "low"].indexOf(b.severity)),
    blocks: [
      { kind: "heatmap", title: "Mention rate by assistant (category questions)", format: "pct", rows: names, cols: assistants, values: names.map((b) => assistants.map((a) => rate(nonBrand.filter((r) => str(r, "assistant") === a), b))), scale: "high-good", domain: [0, 1] },
      { kind: "table", title: "Scorecard by question type", columns: [{ key: "t", label: "Question type" }, ...names.map((b) => ({ key: b, label: b, format: "pct" as const }))], rows: types.map((t) => ({ t, ...Object.fromEntries(names.map((b) => [b, rate(nonBrand.filter((r) => (str(r, "prompt_type") || "other") === t), b)])) })) },
      { kind: "table", title: "Average position when mentioned", columns: [{ key: "b", label: "Brand" }, { key: "p", label: "Avg position", format: "dec" }], rows: names.map((b) => ({ b, p: pos(nonBrand, b) })) },
      { kind: "table", title: "Prompt panel (reuse every quarter)", columns: [{ key: "p", label: "Prompt" }, { key: "t", label: "Type" }], rows: promptPanel(d).map(([p, t]) => ({ p, t })) },
    ],
    downloads: [{ name: "Prompt panel", filename: "ai-prompt-panel.csv", rows: promptPanel(d).map(([p, t]) => ({ Prompt: p, Type: t })) }],
  };
}

export function brandMonitoring(d: Data): SkillResult {
  const all = d.ai_answers ?? [];
  if (!all.length) return empty("No AI answers recorded yet.");
  const I = inputs(d);
  const brand = guessBrand(d, all);
  const runs = [...new Set(all.map((r) => str(r, "run_date")))].sort();
  const now = runs.at(-1)!, prev = runs.at(-2);
  const discontinued = I.list("Discontinued");
  const priceFacts = I.facts.filter((f) => /price/i.test(f.k)).map((f) => f.v);
  const fragranceFree = I.facts.some((f) => /fragrance/i.test(f.k) && /^y/i.test(f.v));
  const check = (claim: string) => {
    const errs: string[] = [];
    const prices = claim.match(/\$\d+(\.\d+)?/g) ?? [];
    if (priceFacts.length && prices.some((p) => !priceFacts.includes(p))) errs.push(`Wrong price (${prices.join(", ")}; actual ${priceFacts.join(", ")})`);
    if (fragranceFree && /fragrance/i.test(claim) && !/fragrance[- ]free|no fragrance|without fragrance/i.test(claim)) errs.push("Says it contains fragrance (it's fragrance-free)");
    for (const p of discontinued) if (claim.toLowerCase().includes(p.toLowerCase())) errs.push(`Mentions ${p}, which is discontinued`);
    return errs;
  };
  const errors = all.filter((r) => str(r, "claim")).flatMap((r) => check(str(r, "claim")).map((e) => ({ run: str(r, "run_date"), assistant: str(r, "assistant"), prompt: str(r, "prompt"), claim: str(r, "claim"), error: e, cited: citesOf(r) })));
  const newErrs = errors.filter((e) => e.run === now && !errors.some((x) => x.run === prev && x.assistant === e.assistant && x.error === e.error));
  const rate = (run: string, a?: string) => { const rs = all.filter((r) => str(r, "run_date") === run && (!a || str(r, "assistant") === a)); return div(rs.filter((r) => brandsOf(r).includes(brand)).length, rs.length) ?? 0; };
  const assistants = [...new Set(all.map((r) => str(r, "assistant")))];
  const source = (e: (typeof errors)[number]) => e.cited.find((c) => !domainOf(c).includes(I.get("Website") || "@@")) ?? "no source cited";
  return {
    summary: `${newErrs.length} new wrong claims about ${brand} since the last run${prev ? ` (${prev})` : ""}: ${[...new Set(newErrs.map((e) => e.error.split(" (")[0]))].join("; ") || "none"}. Mention rate ${prev ? `${fmt(rate(prev), "pct")} → ` : ""}${fmt(rate(now), "pct")}.`,
    kpis: [
      { label: "Wrong claims this run", value: String(errors.filter((e) => e.run === now).length), tone: errors.some((e) => e.run === now) ? "bad" : "good" },
      { label: "New since last run", value: String(newErrs.length) },
      { label: "Mention rate", value: fmt(rate(now), "pct"), hint: prev ? `Was ${fmt(rate(prev), "pct")}` : undefined },
      { label: "Runs on file", value: String(runs.length) },
    ],
    findings: [...groupBy(errors.filter((e) => e.run === now), (e) => e.error.split(" (")[0]).entries()].map(([kind, es]): Finding => ({
      severity: /price|fragrance/i.test(kind) ? "high" : "medium",
      title: `${kind}: ${[...new Set(es.map((e) => e.assistant))].join(", ")}`,
      detail: `"${es[0].claim}" Likely source: ${source(es[0])}. Fix: correct it on your own pages (product page, FAQ, schema) first, then ask the source to update. Draft note: "Hi, your page lists ${brand} as ${es[0].error.toLowerCase()}. The current fact is on ${I.get("Website") || "our site"}; could you update it?"`,
    })),
    blocks: [
      { kind: "table", title: "Error log", columns: [{ key: "run", label: "Run" }, { key: "assistant", label: "Assistant" }, { key: "prompt", label: "Prompt" }, { key: "error", label: "What's wrong" }, { key: "src", label: "Likely source" }],
        rows: errors.map((e) => ({ run: e.run, assistant: e.assistant, prompt: e.prompt, error: e.error, src: source(e) })) },
      { kind: "table", title: "Mention rate by assistant, run over run", columns: [{ key: "a", label: "Assistant" }, ...runs.slice(-4).map((r) => ({ key: r, label: r, format: "pct" as const }))], rows: assistants.map((a) => ({ a, ...Object.fromEntries(runs.slice(-4).map((r) => [r, rate(r, a)])) })) },
      { kind: "text", title: "Monitoring routine", body: [`Run the ${promptPanel(d).filter(([, t]) => t === "brand" || t === "comparison").length} brand and comparison prompts in each assistant every week (Mondays), and after any price, packaging or product change. Upload the results as a new run date; this page compares each run with the one before.`, `Facts it checks today: ${[...I.facts.map((f) => `${f.k} = ${f.v}`), ...discontinued.map((p) => `${p} is discontinued`)].join("; ") || "add \"Fact: …\" rows to Brand inputs"}.`] },
    ],
  };
}

const TYPES: [string, RegExp, number, string][] = [
  ["Listicle / review roundup", /allure|byrdie|vogue|cosmopolitan|best-|roundup|top-\d/i, 3, "Pitch the editor: new data, a sample and a clear reason you belong on the list. These update quarterly."],
  ["Community", /reddit|quora|forum/i, 2, "Join the threads as the brand (clearly labelled): answer questions with facts, not links. Encourage real customers to share routines."],
  ["Video", /youtube|tiktok/i, 2, "Send product to the reviewers already ranking; offer a comparison they can film."],
  ["Review platform", /trustpilot|sephora|ulta|amazon|reviews/i, 2, "Grow review count and answer reviews; AI reads the totals and the replies."],
  ["Medical / reference", /aad\.org|healthline|webmd|mayo|wikipedia|nih/i, 1, "Hard to get into. Publish cited, expert-reviewed content these pages could link to."],
  ["Competitor-owned", /lumea|dewpoint|glowlab/i, 0, "Can't get onto it. Publish your own honest comparison page so assistants have your side."],
  ["Your site", /@@/, 0, "Keep it accurate; it's cited when you're named."],
];
export function citationGaps(d: Data): SkillResult {
  const all = d.ai_answers ?? [];
  if (!all.length) return empty("No AI answers with citations yet.");
  const run = latestRun(all);
  const rows = all.filter((r) => str(r, "run_date") === run);
  const brand = guessBrand(d, rows);
  const site = inputs(d).get("Website");
  const comps = inputs(d).list("Competitors").map((c) => c.toLowerCase().replace(/\s+/g, ""));
  const typeOf = (u: string) => {
    if (site && domainOf(u).includes(site)) return TYPES[6];
    if (comps.some((c) => domainOf(u).replace(/[^a-z]/g, "").includes(c.slice(0, 5)))) return TYPES[5];
    return TYPES.find(([, re]) => re.test(u)) ?? (["Other", /.*/, 1, "Review case by case."] as (typeof TYPES)[number]);
  };
  const urls = new Map<string, { n: number; withYou: number }>();
  for (const r of rows) for (const c of citesOf(r)) { const e = urls.get(c) ?? { n: 0, withYou: 0 }; e.n++; if (brandsOf(r).includes(brand)) e.withYou++; urls.set(c, e); }
  const total = [...urls.values()].reduce((a, e) => a + e.n, 0);
  const ranked = [...urls.entries()].map(([u, e]) => { const t = typeOf(u); return { u, n: e.n, share: e.n / total, you: e.withYou / e.n, type: t[0], attain: t[2], tactic: t[3], score: e.n * t[2] * (1 - e.withYou / e.n) }; }).sort((a, b) => b.n - a.n);
  const top = ranked.slice(0, Math.max(3, ranked.findIndex((_, i) => ranked.slice(0, i + 1).reduce((a, x) => a + x.share, 0) >= 0.6) + 1));
  const opps = [...ranked].filter((r) => r.attain > 0).sort((a, b) => b.score - a.score).slice(0, 5);
  const byType = [...groupBy(ranked, (r) => r.type).entries()].map(([t, rs]) => ({ t, share: rs.reduce((a, r) => a + r.share, 0) }));
  return {
    summary: `${top.length} URLs make up ${fmt(top.reduce((a, r) => a + r.share, 0), "pct")} of everything AI cites for your category. The best opening is ${opps[0]?.u ?? "–"} (${opps[0]?.type.toLowerCase() ?? ""}): cited ${opps[0]?.n ?? 0} times, and you appear in only ${fmt(opps[0]?.you ?? 0, "pct")} of those answers.`,
    kpis: [
      { label: "Distinct sources cited", value: String(ranked.length) },
      { label: `Top ${top.length} sources' share`, value: fmt(top.reduce((a, r) => a + r.share, 0), "pct") },
      { label: "Attainable opportunities", value: String(opps.length) },
    ],
    findings: opps.map((o, i): Finding => ({ severity: i < 2 ? "high" : "medium", title: `${o.u} (${o.type})`, detail: `${o.tactic} Cited ${o.n} times; you're named in ${fmt(o.you, "pct")} of those answers.`, impact: `Attainability ${o.attain}/3` })),
    blocks: [
      { kind: "bar", title: "Citation share by source type", format: "pct", items: byType.sort((a, b) => b.share - a.share).map((b) => ({ label: b.t, value: b.share })) },
      { kind: "table", title: "Most-cited URLs", columns: [{ key: "u", label: "URL" }, { key: "type", label: "Type" }, { key: "n", label: "Citations", format: "num" }, { key: "you", label: "Answers naming you", format: "pct" }, { key: "attain", label: "Attainability (0–3)", format: "num" }], rows: ranked },
      { kind: "text", title: "Outreach brief for the top opportunity", body: opps[0] ? [`Target: ${opps[0].u}`, `Angle: ${inputs(d).list("Proof points")[2] ?? inputs(d).list("Proof points")[0] ?? "new data your brand owns"}. Offer: samples for testing plus the data behind the claim.`, `Ask: consideration for the next update of the page, or a mention where it compares ${inputs(d).get("Hero product").toLowerCase() || "products"}.`] : ["No attainable opportunities found."] },
    ],
  };
}
