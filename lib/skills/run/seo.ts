// SEO skills: answer-ready content (AEO), end-to-end SEO, programmatic SEO builder and playbook.
import type { Data } from "../registry.ts";
import type { Finding, Row, SkillResult } from "../types.ts";
import { fmt, num, str } from "../util.ts";
import { empty } from "./measure.ts";
import { inputs } from "./visibility.ts";
import { slug } from "./tracking.ts";

const yes = (s: string) => /^(y|yes|true|1)$/i.test(s.trim());
// Typical organic CTR by position (rounded industry curve)
const CTR = (p: number) => (p <= 0 ? 0 : p <= 1 ? 0.28 : p <= 2 ? 0.16 : p <= 3 ? 0.11 : p <= 5 ? 0.06 : p <= 10 ? 0.025 : p <= 20 ? 0.006 : 0.002);

export function aeoOptimizer(d: Data): SkillResult {
  const pages = d.site_pages ?? [];
  if (!pages.length) return empty("No site pages yet.");
  const prompts = (d.ai_answers ?? []).map((r) => str(r, "prompt"));
  const scored = pages.filter((p) => num(p, "words") >= 300).map((p) => {
    const checks = [
      { k: "Direct answer in the first 100 words", ok: yes(str(p, "answer_first")), w: 30 },
      { k: "Comparison table", ok: yes(str(p, "table")), w: 15 },
      { k: "FAQ block", ok: yes(str(p, "faq")), w: 20 },
      { k: "Schema markup", ok: yes(str(p, "schema")), w: 15 },
      { k: "Headline phrased like the question", ok: /\?|how|what|which|vs|best|why/i.test(str(p, "h1")), w: 10 },
      { k: "Indexable", ok: !/^n/i.test(str(p, "indexable")), w: 10 },
    ];
    const score = checks.reduce((a, c) => a + (c.ok ? c.w : 0), 0);
    const kw = str(p, "keyword").toLowerCase();
    const words = kw.split(" ").filter((w) => w.length > 3);
    const qs = [...new Set(prompts.filter((q) => words.filter((w) => q.toLowerCase().includes(w)).length >= Math.min(2, words.length)))].slice(0, 5);
    return { url: str(p, "url"), kw, h1: str(p, "h1"), volume: num(p, "volume"), checks, score, qs };
  }).sort((a, b) => a.score * 1 - b.score * 1 || b.volume - a.volume);
  const plan = scored.slice(0, 3);
  const schema = (q: string[]) => JSON.stringify({ "@context": "https://schema.org", "@type": "FAQPage", mainEntity: q.map((x) => ({ "@type": "Question", name: x.replace(/^\w/, (c) => c.toUpperCase()) + (x.endsWith("?") ? "" : "?"), acceptedAnswer: { "@type": "Answer", text: "[40–60 word answer, with one specific number and its source]" } })) });
  return {
    summary: `${scored.filter((s) => s.score < 60).length} of ${scored.length} content pages aren't built for AI answers yet: most lack a direct answer at the top and an FAQ. Start with ${plan[0]?.url ?? "–"} ("${plan[0]?.kw ?? ""}", ${fmt(plan[0]?.volume ?? 0, "num")} searches a month).`,
    kpis: scored.slice(0, 4).map((s) => ({ label: s.url.length > 28 ? s.url.slice(0, 26) + "…" : s.url, value: `${s.score}/100`, tone: s.score >= 70 ? "good" as const : s.score < 40 ? "bad" as const : undefined })),
    findings: plan.map((s): Finding => ({
      severity: s.score < 40 ? "high" : "medium",
      title: `Restructure ${s.url} for "${s.kw}"`,
      detail: `Missing: ${s.checks.filter((c) => !c.ok).map((c) => c.k.toLowerCase()).join(", ")}. Put a 40–60 word answer to "${s.kw}" right under the headline, turn any comparison into a table with numbers and sources, and add an FAQ using the questions people ask AI${s.qs.length ? ` (${s.qs.slice(0, 2).map((q) => `"${q}"`).join(", ")})` : ""}.`,
    })),
    blocks: [
      { kind: "table", title: "Answer-readiness by page", columns: [{ key: "url", label: "Page" }, ...scored[0].checks.map((c) => ({ key: c.k, label: c.k })), { key: "score", label: "Score", format: "num" }],
        rows: scored.map((s) => ({ url: s.url, ...Object.fromEntries(s.checks.map((c) => [c.k, c.ok ? "✓" : "✗"])), score: s.score })) },
      ...plan.map((s) => ({ kind: "text" as const, title: `New structure for ${s.url}`, body: [
        `1. H1: ${/\?|how|what|best|vs/i.test(s.h1) ? s.h1 : `${s.kw.replace(/^\w/, (c) => c.toUpperCase())}: what works and why`}`,
        `2. Direct answer (40–60 words): the one-paragraph answer to "${s.kw}", with one specific number and where it comes from.`,
        "3. Key facts block: 3–5 short claims, each with a number and a source.",
        "4. Comparison table: options as rows; strength, price, best for, downside as columns.",
        `5. FAQ: ${s.qs.length ? s.qs.map((q) => `"${q}"`).join("; ") : "the 4–6 questions customers ask about this topic"}.`,
        `6. FAQPage schema (paste into the page): ${schema(s.qs.length ? s.qs : [s.kw])}`,
      ] })),
      { kind: "text", title: "What this does and doesn't write", body: ["This lays out the structure and schema from your page data and the questions people ask AI. The answer text itself needs your facts; an AI-drafted version comes with Meravo's AI step."] },
    ],
  };
}

export function seoAssistant(d: Data): SkillResult {
  const pages = d.site_pages ?? [];
  if (!pages.length) return empty("No site pages yet.");
  const gaps = d.keyword_gaps ?? [];
  const issues: (Finding & { area: string })[] = [];
  const titles = new Map<string, number>();
  for (const p of pages) titles.set(str(p, "title"), (titles.get(str(p, "title")) ?? 0) + 1);
  for (const p of pages) {
    const u = str(p, "url"), t = str(p, "title"), kw = str(p, "keyword").toLowerCase();
    if (/^n/i.test(str(p, "indexable"))) issues.push({ area: "Technical", severity: "high", title: `${u} is set to noindex`, detail: `It targets "${kw}" (${fmt(num(p, "volume"), "num")} searches/mo) but Google is told not to index it. Remove the noindex tag unless that's deliberate.` });
    if (num(p, "internal_links") === 0) issues.push({ area: "Technical", severity: "high", title: `${u} is an orphan page`, detail: "No other page links to it, so Google rarely visits it. Link to it from the matching product page and the blog hub." });
    if (num(p, "lcp") > 2.5) issues.push({ area: "Technical", severity: num(p, "lcp") > 4 ? "high" : "medium", title: `${u}: slow (LCP ${num(p, "lcp").toFixed(1)}s)`, detail: "Good is under 2.5s. Compress the hero image and defer third-party scripts." });
    if (num(p, "cls") > 0.1) issues.push({ area: "Technical", severity: "medium", title: `${u}: layout shifts (CLS ${num(p, "cls").toFixed(2)})`, detail: "Good is under 0.1. Reserve space for images and banners so the page doesn't jump." });
    if (!yes(str(p, "schema"))) issues.push({ area: "On-page", severity: "low", title: `${u} has no schema`, detail: "Add Product, Article or FAQPage markup so search engines and AI can read it." });
    if (t.length > 60) issues.push({ area: "On-page", severity: "medium", title: `${u}: title is ${t.length} characters`, detail: `Google cuts it after ~60. Lead with "${kw}".` });
    if (!str(p, "meta")) issues.push({ area: "On-page", severity: "medium", title: `${u}: no meta description`, detail: "Write ~150 characters with the keyword and a reason to click." });
    if (kw && !t.toLowerCase().includes(kw.split(" ").slice(0, 2).join(" "))) issues.push({ area: "On-page", severity: "low", title: `${u}: title doesn't contain its keyword`, detail: `Target "${kw}"; current title "${t}".` });
    if ((titles.get(t) ?? 0) > 1) issues.push({ area: "On-page", severity: "medium", title: `Duplicate title on ${u}`, detail: "Each page needs its own title." });
    if (num(p, "words") < 300 && !/^\/(collections|products|pages)?\/?$/.test(u)) issues.push({ area: "On-page", severity: "medium", title: `${u} is thin (${num(p, "words")} words)`, detail: "Too little to rank for an informational query. Expand with the questions people ask." });
  }
  const striking = pages.filter((p) => num(p, "position") >= 4 && num(p, "position") <= 20).map((p) => ({ u: str(p, "url"), kw: str(p, "keyword"), pos: num(p, "position"), vol: num(p, "volume"), gain: num(p, "volume") * (CTR(3) - CTR(num(p, "position"))) })).sort((a, b) => b.gain - a.gain);
  const gapList = gaps.map((g) => ({ kw: str(g, "keyword"), vol: num(g, "volume"), comp: str(g, "competitor"), theirs: num(g, "their_position"), yours: num(g, "your_position"), intent: str(g, "intent") })).sort((a, b) => b.vol - a.vol);
  const brief = gapList[0];
  const linkSrc = [...new Set((d.ai_answers ?? []).flatMap((r) => str(r, "cited").split(";").map((x) => x.trim())).filter((u) => /allure|byrdie|vogue|best/i.test(u)))];
  const order = { high: 0, medium: 1, low: 2 } as const;
  return {
    summary: `${issues.filter((i) => i.severity === "high").length} urgent technical problems (start with ${issues.find((i) => i.severity === "high")?.title ?? "none"}). ${striking.length} pages sit on page 1–2 and could gain ~${fmt(striking.reduce((a, s) => a + s.gain, 0), "num")} clicks a month by moving into the top 3. Biggest content gap: "${brief?.kw ?? "–"}".`,
    kpis: [
      { label: "Technical issues", value: String(issues.filter((i) => i.area === "Technical").length), tone: issues.some((i) => i.area === "Technical" && i.severity === "high") ? "bad" : undefined },
      { label: "On-page fixes", value: String(issues.filter((i) => i.area === "On-page").length) },
      { label: "Striking-distance clicks", value: `+${fmt(striking.reduce((a, s) => a + s.gain, 0), "num")}/mo` },
      { label: "Content gaps", value: String(gapList.length) },
    ],
    findings: [...issues].sort((a, b) => order[a.severity] - order[b.severity]).map(({ area, ...f }) => ({ ...f, title: `${area}: ${f.title}` })),
    blocks: [
      { kind: "table", title: "Quick wins: pages close to the top 3", columns: [{ key: "u", label: "Page" }, { key: "kw", label: "Keyword" }, { key: "pos", label: "Position", format: "dec" }, { key: "vol", label: "Searches/mo", format: "num" }, { key: "gain", label: "Clicks if top 3", format: "num" }], rows: striking },
      { kind: "table", title: "Content gaps (competitors rank, you don't)", columns: [{ key: "kw", label: "Keyword" }, { key: "vol", label: "Searches/mo", format: "num" }, { key: "comp", label: "Who ranks" }, { key: "theirs", label: "Their position", format: "num" }, { key: "yours", label: "Yours", format: "num" }, { key: "intent", label: "Intent" }], rows: gapList },
      ...(brief ? [{ kind: "text" as const, title: `Content brief: "${brief.kw}"`, body: [
        `Title: ${brief.kw.replace(/^\w/, (c) => c.toUpperCase())}${/^(can|does|is|how|what)/i.test(brief.kw) ? "? (Answered by a chemist)" : ` (${new Date().getFullYear()} guide)`} — under 60 characters.`,
        `Intent: ${brief.intent || "informational"}. ${brief.comp} ranks #${brief.theirs}. Target length 1,200–1,800 words.`,
        "Outline: direct answer (40–60 words) · why it matters · step by step / how to use · comparison table · common mistakes · FAQ (4–6 questions) · product recommendation with link.",
        `Internal links: link from ${pages.find((p) => /product/.test(str(p, "url")))?.url ?? "the matching product page"} and the blog hub; link out to 1–2 expert sources.`,
      ] }] : []),
      { kind: "text", title: "Backlink opportunities", body: linkSrc.length ? [`Roundups AI already cites in your category: ${linkSrc.join(", ")}. Pitch them with samples and a data point only you have.`] : ["Upload AI answers (AI visibility audit) to see which roundups are worth pitching."] },
    ],
  };
}

export function pseoBuilder(d: Data): SkillResult {
  const I = inputs(d);
  const ingredients = I.list("Ingredients"), concerns = I.list("Skin concerns"), types = I.list("Skin types");
  if (!ingredients.length || !concerns.length) return empty("Add Ingredients and Skin concerns to Brand inputs to design the page set.");
  const brand = I.get("Brand") || "Brand";
  const products = I.list("Products").map((p) => { const [name, ings] = p.split(":"); return { name: name.trim(), ings: (ings ?? "").split(",").map((x) => x.trim().toLowerCase()) }; });
  const productFor = (ing: string) => products.find((p) => p.ings.includes(ing.toLowerCase()))?.name ?? "";
  const pages: Row[] = [];
  for (const i of ingredients) for (const c of concerns) pages.push({ type: "Directory", url: `/learn/${slug(i).replace(/_/g, "-")}-for-${slug(c).replace(/_/g, "-")}`, title: `${i} for ${c}: Does It Work? - ${brand}`, product: productFor(i), unique: productFor(i) ? 3 : 2 });
  for (const i of ingredients) pages.push({ type: "Definition", url: `/learn/what-is-${slug(i).replace(/_/g, "-")}`, title: `What Is ${i}? Benefits, Side Effects + How to Use - ${brand}`, product: productFor(i), unique: 4 });
  for (let a = 0; a < ingredients.length; a++) for (let b = a + 1; b < ingredients.length; b++) pages.push({ type: "Comparison", url: `/learn/${slug(ingredients[a]).replace(/_/g, "-")}-vs-${slug(ingredients[b]).replace(/_/g, "-")}`, title: `${ingredients[a]} vs ${ingredients[b]}: Which Is Better for You? - ${brand}`, product: productFor(ingredients[a]) || productFor(ingredients[b]), unique: 3 });
  for (const t of types) for (const c of concerns.slice(0, 3)) pages.push({ type: "Directory", url: `/routines/${slug(t)}-skin-${slug(c).replace(/_/g, "-")}`, title: `Best Routine for ${t} Skin with ${c} - ${brand}`, product: products[0]?.name ?? "", unique: 3 });
  const indexable = pages.filter((p) => Number(p.unique) >= 3);
  const byType = (t: string) => pages.filter((p) => p.type === t).length;
  const schema = JSON.stringify({ "@context": "https://schema.org", "@type": "Article", headline: "{{title}}", about: [{ "@type": "Thing", name: "{{ingredient}}" }, { "@type": "Thing", name: "{{concern}}" }], mentions: { "@type": "Product", name: "{{product}}", brand }, breadcrumb: { "@type": "BreadcrumbList", itemListElement: ["Learn", "{{ingredient}}", "{{title}}"] } });
  return {
    summary: `${pages.length} pages from your ${ingredients.length} ingredients, ${concerns.length} concerns and ${types.length} skin types: ${byType("Directory")} "X for Y" and routine pages, ${byType("Definition")} definitions and ${byType("Comparison")} comparisons. ${indexable.length} have enough unique data to index on day one; the rest stay noindex until they do.`,
    kpis: [
      { label: "Pages designed", value: fmt(pages.length, "num") },
      { label: "Index on launch", value: fmt(indexable.length, "num"), tone: "good" },
      { label: "Held back (thin)", value: fmt(pages.length - indexable.length, "num") },
      { label: "Hubs", value: String(ingredients.length + types.length) },
    ],
    findings: [
      { severity: "medium", title: "Start with the comparison pages", detail: `"${ingredients[0]} vs ${ingredients[1]}" style queries are high-intent and AI assistants quote comparison tables. Launch ${byType("Comparison")} of them first, hand-checked.` },
      { severity: "medium", title: "Thin-content rule", detail: "Every page needs 3+ fields that change per page (not just the name): the concentration that works, time to results, who should avoid it, and the matching product. Pages missing a product match stay noindex. Kill any page with 0 impressions after 90 days." },
    ],
    blocks: [
      { kind: "table", title: "Page types", columns: [{ key: "type", label: "Type" }, { key: "url", label: "URL pattern" }, { key: "title", label: "Title formula" }, { key: "n", label: "Pages", format: "num" }],
        rows: [
          { type: "Directory", url: "/learn/[ingredient]-for-[concern]", title: "[Ingredient] for [Concern]: Does It Work? - Brand", n: ingredients.length * concerns.length },
          { type: "Definition", url: "/learn/what-is-[ingredient]", title: "What Is [Ingredient]? Benefits, Side Effects + How to Use - Brand", n: byType("Definition") },
          { type: "Comparison", url: "/learn/[a]-vs-[b]", title: "[A] vs [B]: Which Is Better for You? - Brand", n: byType("Comparison") },
          { type: "Directory", url: "/routines/[type]-skin-[concern]", title: "Best Routine for [Type] Skin with [Concern] - Brand", n: types.length * Math.min(3, concerns.length) },
        ] },
      { kind: "text", title: "Page template", body: ["Intro, 80–150 words, specific to this pair (never a name swap) · Data block: concentration that works, time to results, who should avoid it, pairs well with / avoid with · How to use (steps) · Related pages (3–5 siblings + 1 comparison) · Product block with CTA · FAQ (3 questions) · Sources.", `Internal links: hub /learn/[ingredient] links to every spoke; every spoke links to its hub, 3–5 siblings and 1 comparison page.`, `Schema (per page, values filled from the data): ${schema}`] },
      { kind: "table", title: "First 30 pages", columns: [{ key: "type", label: "Type" }, { key: "url", label: "URL" }, { key: "title", label: "Title" }, { key: "product", label: "Product link" }, { key: "idx", label: "Index?" }], rows: pages.slice(0, 30).map((p) => ({ ...p, idx: Number(p.unique) >= 3 ? "Yes" : "Not yet" })) },
    ],
    downloads: [{ name: "Full page list", filename: "programmatic-pages.csv", rows: pages.map((p) => ({ Type: String(p.type), URL: String(p.url), Title: String(p.title), Product: String(p.product), Index: Number(p.unique) >= 3 ? "Yes" : "No" })) }],
  };
}

// The seven plays and their proof points, quoted from the skill (sitemaps + Ahrefs, pulled Sep 2026).
export const PLAYS = [
  { n: 1, play: "A page for every entity in your database", who: "Clay", data: "Your own dataset (companies, people, products)", proof: "20,692 company dossier pages + 476 \"generate [industry] leads\" tools → 15K AI citations/mo" },
  { n: 2, play: "A page for every pair of things you connect", who: "Zapier", data: "List of integrations or compatible items", proof: "110,000 \"[App A] + [App B]\" pages → 4.2M organic visits/mo, 161K AI citations/mo" },
  { n: 3, play: "A page for every item × every environment", who: "Composio", data: "Items × frameworks, platforms, use cases", proof: "18,395 \"[app] for [framework]\" pages → 47K organic visits/mo on 582 keywords" },
  { n: 4, play: "Let users publish the pages", who: "Gamma", data: "Public user-generated content", proof: "120,000+ indexed user decks + 410 guide pages × 24 languages → 3.4M organic visits/mo" },
  { n: 5, play: "Make every customer link back", who: "Mintlify", data: "A product that lives on the customer's domain", proof: "2,506 pages of its own, 19,800 referring domains, DR 90" },
  { n: 6, play: "A page for every language and locale", who: "HeyGen", data: "Languages, regions, formats you support", proof: "102 translate pairs, 68 TTS languages, 260 tool pages × 12 locales → 1.5M organic visits/mo" },
  { n: 7, play: "A free tool for every job your buyer does", who: "HubSpot", data: "Small jobs adjacent to the product", proof: "Website grader, email signature maker, 64 \"[tool] vs HubSpot\" pages → 4.0M organic visits/mo, 84K AI citations/mo" },
];
export function pseoPlaybook(d: Data): SkillResult {
  const I = inputs(d);
  const ing = I.list("Ingredients").length, con = I.list("Skin concerns").length, types = I.list("Skin types").length, langs = I.list("Languages").length, tools = I.list("Free tools"), ugc = I.list("User content"), products = I.list("Products").length;
  if (!ing && !products) return empty("Add products, ingredients and concerns to Brand inputs to score the plays.");
  // Scores: data / demand / answers a question / path to purchase (0–3 each, per the skill's table)
  const s = [
    [products ? 2 : 0, 2, 2, 3, "Product + ingredient pages: you own the catalog, but it's a few dozen entities, not thousands."],
    [ing >= 4 ? 3 : 1, 3, 3, 2, `"Can I use X with Y" pairs: ${(ing * (ing - 1)) / 2} ingredient pairs, a question people ask constantly.`],
    [ing && con ? 3 : 1, 3, 2, 2, `Ingredient × concern and skin type × concern: ${ing * con + types * Math.min(3, con)} pages from data you already have.`],
    [ugc.length ? 1 : 0, 1, 2, 1, "Customer routines and before/afters could become pages, but you'd need opt-in and moderation."],
    [0, 0, 0, 0, "Doesn't apply: your product doesn't live on customers' websites."],
    [langs > 1 ? 2 : 0, langs > 1 ? 2 : 0, 1, 1, langs > 1 ? `${langs} languages supported.` : "English only today, so nothing to multiply yet."],
    [tools.length ? 3 : 1, 3, 3, 3, tools.length ? `You already have a ${tools[0].toLowerCase()}; spin off small tools (routine builder, ingredient conflict checker, "is my vitamin C still good?" checker).` : "Small tools for buyer jobs."],
  ].map((x, i) => ({ ...PLAYS[i], scores: x.slice(0, 4) as number[], why: x[4] as string, total: (x.slice(0, 4) as number[]).reduce((a, b) => a + b, 0) }));
  const picks = s.filter((p) => p.scores[2] > 0).sort((a, b) => b.total - a.total).slice(0, 3);
  return {
    summary: `Your best plays: ${picks.map((p) => `#${p.n} ${p.play.toLowerCase()} (${p.who}, ${p.total}/12)`).join("; ")}. Do one well before starting the next: one play done at 1,000+ pages beats seven done at 50.`,
    kpis: picks.map((p) => ({ label: `Play #${p.n}`, value: `${p.total}/12`, hint: p.who })),
    findings: picks.map((p, i): Finding => ({ severity: i === 0 ? "high" : "medium", title: `Play #${p.n}: ${p.play}`, detail: `${p.why} Proven by ${p.who}: ${p.proof}.` })),
    blocks: [
      { kind: "table", title: "The seven plays, scored for you (0–3 each)", columns: [{ key: "n", label: "#" }, { key: "play", label: "Play" }, { key: "who", label: "Proven by" }, { key: "s0", label: "Data", format: "num" }, { key: "s1", label: "Demand", format: "num" }, { key: "s2", label: "Answers a question", format: "num" }, { key: "s3", label: "Path to purchase", format: "num" }, { key: "total", label: "Total", format: "num" }],
        rows: s.map((p) => ({ n: p.n, play: p.play, who: p.who, s0: p.scores[0], s1: p.scores[1], s2: p.scores[2], s3: p.scores[3], total: p.total })) },
      ...picks.map((p) => ({ kind: "text" as const, title: `Design card: play #${p.n}`, body: [
        p.n === 7 ? "Entity list: one page per small job (routine builder, ingredient conflict checker, \"has my vitamin C oxidised?\" checker, SPF reapplication timer). URL: /tools/[tool-slug]. Title: [Job] Tool (Free) - Brand." : p.n === 2 ? "Entity list: every pair of ingredients you sell or customers ask about. URL: /pairs/[a]-and-[b]. Title: Can You Use [A] with [B]? - Brand." : p.n === 3 ? "Entity list: ingredient × concern and skin type × concern. URL: /learn/[ingredient]-for-[concern]. Title: [Ingredient] for [Concern]: Does It Work? - Brand." : "Entity list: products and ingredients. URL: /ingredients/[slug]. Title: [Ingredient]: What It Does + Products - Brand.",
        "Unique data per page: 3+ fields that change (concentration, time to results, who should avoid it, the verdict). Sections: entity-specific intro (80–150 words), data block, how-to, related pages, CTA.",
        "Internal links: hub → every spoke; every spoke → hub + 3–5 siblings + 1 comparison page. Schema: FAQPage / Product + BreadcrumbList.",
        "Rollout: 10 pages by hand → first 50 + hub + sitemap (all indexed within 14 days) → batches of 500 a week. Noindex anything below the unique-data bar; kill pages with 0 impressions after 90 days.",
        "AI-citation check: ask ChatGPT, Perplexity and AI Overviews the page's question each month. If it ranks in Google but isn't cited, move the answer to the first 50 words and add a table.",
      ] })),
    ],
  };
}
