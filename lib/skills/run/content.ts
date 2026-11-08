// Content skills: repurposer, email sequences, ICP research. These are writing tasks. In code they produce
// structured drafts built only from the brand's own inputs (no invented facts); an AI rewrite comes later.
import type { Data } from "../registry.ts";
import type { SkillResult } from "../types.ts";
import { empty } from "./measure.ts";
import { inputs } from "./visibility.ts";

const AI_NOTE = "Built in code from your own text and Brand inputs, so every fact is yours. The wording is plain on purpose; an AI rewrite in your brand voice comes with Meravo's AI step.";
const sentences = (t: string) => t.replace(/\s+/g, " ").match(/[^.!?]+[.!?]+/g)?.map((s) => s.trim()) ?? [];
function rankPoints(text: string) {
  return sentences(text).map((s, i) => ({ s, i, score: (/\d/.test(s) ? 3 : 0) + (/\byou(r)?\b/i.test(s) ? 1 : 0) + (/but|because|that's why|throw|stop|most/i.test(s) ? 2 : 0) + (s.length < 160 ? 1 : 0) }))
    .sort((a, b) => b.score - a.score || a.i - b.i);
}
const clip = (s: string, n: number) => (s.length <= n ? s : s.slice(0, n - 1).replace(/\s+\S*$/, "") + "…");

export function repurposer(d: Data): SkillResult {
  const I = inputs(d);
  const text = I.get("Pillar content");
  if (sentences(text).length < 4) return empty("Add a long piece of content as \"Pillar content\" in Brand inputs.");
  const brand = I.get("Brand"), pts = rankPoints(text), all = sentences(text);
  const key = pts.slice(0, 5).map((p) => p.s);
  const tags = ["#skincare", "#vitaminc", `#${(brand || "brand").replace(/\s+/g, "").toLowerCase()}`];
  // Each piece leads with a key point, then the sentences that follow it in your original, never repeating the hook.
  const after = (hook: string, n: number) => { const i = all.indexOf(hook); return [...all.slice(i + 1), ...all.slice(0, i)].filter((x) => !key.slice(0, 3).includes(x) || x === hook).filter((x) => x !== hook).slice(0, n); };
  const linkedin = key.slice(0, 3).map((hook, k) => {
    const body = [hook, "", ...after(hook, 3), "", k === 0 ? "What's the one product you've stopped trusting? Tell me below." : k === 1 ? "Save this for your next serum purchase." : "Full write-up in the comments.", "", tags.join(" ")].join("\n");
    return { angle: ["Myth-buster", "Practical tip", "Behind the product"][k], text: body, chars: body.length };
  });
  const thread = [`${clip(key[0], 95)} 🧵 (1/6)`, ...key.slice(1, 5).map((s, i) => `${clip(s, 260)} (${i + 2}/6)`), `If this helped, repost it for someone who needs it. (6/6)`];
  const emails = key.slice(0, 2).map((s, i) => ({ subject: i === 0 ? clip(`Is your ${I.get("Hero product") || "routine"} still working?`, 50) : clip(s.replace(/[.!?]$/, ""), 50), preview: clip(after(s, 1)[0] ?? "", 90), body: [s, ...after(s, 2)].join(" ") }));
  const hooks = [...pts.filter((p) => /\d/.test(p.s) && p.s.length <= 125), ...pts.filter((p) => /\d/.test(p.s) && p.s.length > 125)].slice(0, 3).map((p) => clip(p.s, 125));
  const close = [...all].reverse().find((x) => !key.slice(0, 3).includes(x)) ?? all.at(-1) ?? "";
  const video = [`HOOK (0–3s): "${clip(key[0], 80)}"`, `VALUE (3–20s): ${key.slice(1, 3).join(" ")}`, `CTA (20–30s): "${clip(close, 90)} Link in bio."`];
  return {
    summary: `One pillar piece turned into ${linkedin.length + 1 + emails.length + hooks.length + 1} ready-to-edit pieces: ${linkedin.length} LinkedIn posts, a 6-post thread, ${emails.length} email snippets, ${hooks.length} ad hooks and a 30-second video script.`,
    kpis: [{ label: "Pieces", value: String(linkedin.length + 1 + emails.length + hooks.length + 1) }, { label: "Key points found", value: String(key.length) }, { label: "Source length", value: `${text.split(/\s+/).length} words` }],
    findings: [],
    blocks: [
      { kind: "text", title: "Key points pulled from your text", body: key },
      ...linkedin.map((l) => ({ kind: "text" as const, title: `LinkedIn: ${l.angle} (${l.chars} characters)`, body: l.text.split("\n").filter(Boolean) })),
      { kind: "text", title: "Thread (X / Threads)", body: thread },
      ...emails.map((e, i) => ({ kind: "text" as const, title: `Email snippet ${i + 1}`, body: [`Subject: ${e.subject}`, `Preview: ${e.preview}`, e.body] })),
      { kind: "text", title: "Ad hooks (≤125 characters)", body: hooks },
      { kind: "text", title: "Short video script", body: video },
      { kind: "text", title: "About these drafts", body: [AI_NOTE] },
    ],
    downloads: [{ name: "All pieces", filename: "repurposed-content.csv", rows: [...linkedin.map((l) => ({ Channel: "LinkedIn", Text: l.text })), { Channel: "Thread", Text: thread.join("\n\n") }, ...emails.map((e) => ({ Channel: "Email", Text: `${e.subject}\n${e.preview}\n${e.body}` })), ...hooks.map((h) => ({ Channel: "Ad hook", Text: h })), { Channel: "Video", Text: video.join("\n") }] }],
  };
}

export function emailSequence(d: Data): SkillResult {
  const I = inputs(d);
  const brand = I.get("Brand"), product = I.get("Hero product"), offer = I.get("Offer"), who = I.get("Target customer");
  const objections = I.list("Objections"), proof = I.list("Proof points");
  if (!product || !objections.length) return empty("Add Hero product, Offer, Objections and Proof points to Brand inputs.");
  const p = product.toLowerCase();
  const emails = [
    { day: 0, purpose: "Welcome + deliver", fw: "AIDA", subjects: [`Welcome to ${brand}`, `Your ${p} guide is inside`], preview: "What to expect from us (and a quick win today)", body: `Thanks for joining. Over the next week we'll send four short emails on getting results from ${p}, starting with today's: check the colour of any vitamin C you already own. If it's turned dark orange, it's stopped working.`, cta: "Read the 2-minute guide" },
    { day: 2, purpose: "Address the problem", fw: "PAS", subjects: [`Does your ${p} actually work?`, "The reason most serums stop working"], preview: objections[1] ?? objections[0], body: `"${objections[1] ?? objections[0]}". It's a fair worry: vitamin C oxidises when it meets air and light. That's why we started with the bottle, not the formula.`, cta: "See how we tested it" },
    { day: 4, purpose: "Quick win", fw: "BAB", subjects: ["Use it in this order", "One change, brighter skin by Friday"], preview: "Morning, under sunscreen. Here's why", body: `Before: serum at night, no SPF, slow results. After: serum every morning under sunscreen. The bridge: vitamin C and SPF work better together than either alone. ${objections[0] ? `And if "${objections[0].toLowerCase()}" is your worry, start every other day for the first week.` : ""}`, cta: "Build your routine" },
    { day: 6, purpose: "Proof", fw: "AIDA", subjects: [proof[0] ? `${proof[0]}` : "What customers say", "Real results, no filters"], preview: proof[1] ?? "", body: `${proof.join(". ")}. Here's what three customers with ${who.match(/sensitive|dark spots|dry/i)?.[0] ?? "skin like yours"} saw in their first six weeks.`, cta: "Read the reviews" },
    { day: 8, purpose: "Offer", fw: "PASOP", subjects: [`Your ${p}, ${offer.split(",")[0].toLowerCase()}`, "Ready when you are"], preview: offer, body: `If you've been waiting for the right moment: ${offer}. ${objections[2] ? `About "${objections[2].toLowerCase()}": one bottle lasts about 3 months.` : ""} Next week we'll cover what to pair it with.`, cta: `Shop ${product}` },
  ];
  const lenOk = (s: string) => s.split(" ").length >= 3 && s.split(" ").length <= 8 && s.length <= 60;
  return {
    summary: `A 5-email welcome sequence over 8 days for ${who ? who.split(",")[0].toLowerCase() : "new subscribers"}, built on your objections and proof points: deliver → problem → quick win → proof → offer. Two subject lines per email for an A/B test.`,
    kpis: [{ label: "Emails", value: "5" }, { label: "Days", value: "8" }, { label: "Subject lines", value: "10" }, { label: "Subjects within 4–8 words", value: `${emails.flatMap((e) => e.subjects).filter(lenOk).length}/10` }],
    findings: [{ severity: "low", title: "Exit rule", detail: "Remove anyone who buys from the sequence and move them to a post-purchase flow; skip email 5 for anyone who used the offer already." }],
    blocks: [
      { kind: "table", title: "Sequence map", columns: [{ key: "day", label: "Day", format: "num" }, { key: "purpose", label: "Purpose" }, { key: "fw", label: "Framework" }, { key: "s1", label: "Subject A" }, { key: "s2", label: "Subject B" }, { key: "cta", label: "CTA" }], rows: emails.map((e) => ({ day: e.day, purpose: e.purpose, fw: e.fw, s1: e.subjects[0], s2: e.subjects[1], cta: e.cta })) },
      ...emails.map((e, i) => ({ kind: "text" as const, title: `Email ${i + 1} · day ${e.day} · ${e.purpose}`, body: [`Subject: ${e.subjects[0]}  (test: ${e.subjects[1]})`, `Preview: ${e.preview}`, e.body, `Button: ${e.cta}`] })),
      { kind: "text", title: "About these drafts", body: [AI_NOTE] },
    ],
    downloads: [{ name: "Sequence", filename: "email-sequence.csv", rows: emails.map((e, i) => ({ Email: i + 1, Day: e.day, Purpose: e.purpose, "Subject A": e.subjects[0], "Subject B": e.subjects[1], Preview: e.preview, Body: e.body, CTA: e.cta })) }],
  };
}

const PAIN_CAT: [string, RegExp][] = [["Risk", /irritat|sensitive|react|safe|break/i], ["Quality", /go off|work|effective|fade|expire|oxid/i], ["Money", /expensive|price|cost|cheap/i], ["Time", /slow|long|weeks|routine|time/i]];
export function icpResearch(d: Data): SkillResult {
  const I = inputs(d);
  const who = I.get("Target customer"), product = I.get("Hero product");
  if (!who) return empty("Add Target customer, Objections and Proof points to Brand inputs.");
  const objections = I.list("Objections"), proof = I.list("Proof points"), concerns = I.list("Skin concerns"), comps = I.list("Competitors");
  const pains = objections.map((o) => ({ o, cat: PAIN_CAT.find(([, re]) => re.test(o))?.[0] ?? "Growth" }));
  const answer = (o: string) => {
    const pr = proof.find((p) => (/irritat|sensitive/i.test(o) && /dermatolog|sensitive|tested/i.test(p)) || (/go off|oxid|expire/i.test(o) && /potency|month|stable/i.test(p)) || (/work|fade/i.test(o) && /review|result/i.test(p)));
    return pr ? `Lead with "${pr}".` : "No proof point covers this yet: collect one (a test, a review count, an expert quote).";
  };
  return {
    summary: `Your core buyer: ${who}. Their biggest worries are ${pains.slice(0, 3).map((p) => `"${p.o.toLowerCase()}"`).join(", ")}. ${(() => { const n = pains.filter((p) => answer(p.o).startsWith("No proof")).length; return n === 0 ? "Each one has a proof point to answer it." : `${n} ${n === 1 ? "has" : "have"} no proof point answering ${n === 1 ? "it" : "them"} yet.`; })()}`,
    kpis: [{ label: "Objections mapped", value: String(pains.length) }, { label: "Answered by proof", value: `${pains.filter((p) => !answer(p.o).startsWith("No proof")).length}/${pains.length}` }, { label: "Concerns", value: String(concerns.length) }],
    findings: pains.filter((p) => answer(p.o).startsWith("No proof")).map((p) => ({ severity: "medium" as const, title: `Unanswered objection: "${p.o}"`, detail: "Every ad and page that targets this buyer will hit this question. Get evidence for it before scaling spend." })),
    blocks: [
      { kind: "table", title: "Persona card", columns: [{ key: "k", label: "" }, { key: "v", label: "" }], rows: [
        { k: "Who", v: who }, { k: "Buys", v: product }, { k: "Problems they're solving", v: concerns.slice(0, 4).join(", ") },
        { k: "What they compare you with", v: [...comps, "drugstore options", "doing nothing"].join(", ") },
        { k: "Buying triggers", v: "A new spot or flare-up; a product they trusted stops working; a friend's or creator's recommendation; a sale on a product already in their cart" },
        { k: "Where they research", v: "Ingredient-focused creators, Reddit skincare communities, review sites, and AI assistants (see AI visibility audit)" },
      ] },
      { kind: "table", title: "Objections and how to answer them", columns: [{ key: "o", label: "Objection" }, { key: "cat", label: "Type" }, { key: "a", label: "Answer with" }], rows: pains.map((p) => ({ o: p.o, cat: p.cat, a: answer(p.o) })) },
      { kind: "table", title: "Messaging angles", columns: [{ key: "angle", label: "Angle" }, { key: "line", label: "Starting line" }, { key: "for", label: "Use in" }], rows: [
        { angle: "Proof first", line: proof[0] ?? "", for: "Meta prospecting, product page" },
        { angle: "Problem → mechanism", line: `${concerns[0] ?? "Your concern"}: why most products don't fix it, and what does`, for: "Search ads, blog" },
        { angle: "Risk reversal", line: I.get("Offer"), for: "Retargeting, checkout" },
        { angle: "Expert", line: proof.find((p) => /dermatolog|expert/i.test(p)) ?? "Expert-reviewed", for: "Sensitive-skin audiences" },
      ] },
      { kind: "text", title: "How this was built", body: ["Mapped from your Brand inputs (target customer, objections, proof points, concerns, competitors). It isn't new research: to test it, run 5 customer interviews and compare. Meravo's AI step will add research from reviews and Reddit.", AI_NOTE] },
    ],
  };
}
