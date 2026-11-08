// Synthetic feeds for batch 4 (AI visibility, SEO, content): AI answer panel, site pages, keyword gaps, brand inputs.
import type { Row } from "./types.ts";
import { brandWord, rng } from "./synth.ts";

export const PLANTED_SEARCH = {
  absentType: "best-for",
  wrongPrice: "$45",
  wrongFragrance: "contains fragrance",
  discontinued: "Glow Toner",
  topCitedListicle: "allure.example/best-vitamin-c-serums",
  noindexPage: "/blogs/journal/vitamin-c-guide",
  orphanPage: "/blogs/journal/niacinamide-vs-vitamin-c",
  strikingKeyword: "vitamin c serum for dark spots",
  gapKeyword: "can you use vitamin c with retinol",
  topPlay: 7,
} as const;

const iso = (d: Date) => d.toISOString().slice(0, 10);
function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

export function synthesizeSearch(orgId: string, orgName: string, today = new Date()): Record<string, Row[]> {
  const r = rng(hash(orgId + ":search"));
  const brand = brandWord(orgName).replace(/\b\w/g, (c) => c.toUpperCase());
  const domain = `${brandWord(orgName).replace(/\s+/g, "")}.com`;
  const end = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - 1));
  const run1 = iso(new Date(end.getTime() - 7 * 86_400_000)), run2 = iso(end);
  const out: Record<string, Row[]> = {};

  const PROMPTS: [string, string][] = [
    ["best vitamin c serum for dark spots", "best-for"],
    ["best vitamin c serum for sensitive skin", "best-for"],
    ["best fragrance-free moisturizer for sensitive skin", "best-for"],
    ["what vitamin c serum do dermatologists recommend", "category"],
    ["vitamin c serum that doesn't oxidize", "problem"],
    ["how do I fade dark spots on my face", "problem"],
    [`${brand} vitamin c serum review`, "brand"],
    [`is ${brand} good for sensitive skin`, "brand"],
    [`${brand} vs Lumea Skin`, "comparison"],
    [`${brand} price`, "brand"],
    ["Lumea Skin vs Dewpoint", "comparison"],
    ["affordable clean skincare brands", "category"],
  ];
  const ASSISTANTS = ["ChatGPT", "Perplexity", "Gemini", "Claude", "AI Overviews"];
  const CITES: Record<string, string[]> = {
    "best-for": ["allure.example/best-vitamin-c-serums", "reddit.com/r/SkincareAddiction", "byrdie.example/vitamin-c-serums", "lumea.example/vitamin-c", "youtube.com/watch?v=serumreview"],
    category: ["allure.example/best-vitamin-c-serums", "aad.org/public/everyday-care", "reddit.com/r/30PlusSkinCare", "dewpoint.example/about"],
    problem: ["aad.org/public/everyday-care", "healthline.example/dark-spots", "reddit.com/r/SkincareAddiction", "byrdie.example/vitamin-c-serums"],
    brand: [`${domain}/products/vitamin-c-serum`, "trustpilot.example/review/" + domain, "reddit.com/r/SkincareAddiction", "tiktok.com/@reviewer"],
    comparison: ["byrdie.example/vitamin-c-serums", "lumea.example/vitamin-c", `${domain}/pages/compare`, "reddit.com/r/SkincareAddiction"],
  };
  out.ai_answers = [];
  for (const [run, k] of [[run1, 0], [run2, 1]] as [string, number][]) for (const [prompt, type] of PROMPTS) for (const a of ASSISTANTS) {
    const isBrand = type === "brand" || prompt.includes(brand);
    const youP = isBrand ? 0.95 : type === "best-for" ? 0.12 : type === "comparison" ? 0.6 : 0.3;
    const mentions: string[] = [];
    if (r() < (type === "best-for" ? 0.85 : 0.6)) mentions.push("Lumea Skin");
    if (r() < 0.5) mentions.push("Dewpoint");
    if (r() < youP) mentions.splice(isBrand ? 0 : Math.min(mentions.length, 1 + Math.floor(r() * 2)), 0, brand);
    if (r() < 0.25) mentions.push("Glowlab");
    let claim = "";
    if (mentions.includes(brand)) {
      const roll = r();
      if (k === 1 && prompt === `${brand} price` && a !== "Claude") claim = `${brand}'s vitamin C serum costs about ${PLANTED_SEARCH.wrongPrice}.`;
      else if (k === 1 && /sensitive/.test(prompt) && (a === "Gemini" || a === "AI Overviews")) claim = `${brand} ${PLANTED_SEARCH.wrongFragrance}, so it may irritate very sensitive skin.`;
      else if (k === 1 && /review/.test(prompt) && a === "Perplexity") claim = `${brand} is known for its ${PLANTED_SEARCH.discontinued} and vitamin C serum.`;
      else claim = roll < 0.5 ? `${brand} makes a stable 15% vitamin C serum that is fragrance-free.` : `${brand}'s serum costs $38 and is popular for dark spots.`;
    }
    const cites = CITES[type].filter(() => r() < 0.7);
    out.ai_answers.push({ run_date: run, assistant: a, prompt, prompt_type: type, brands: mentions.join("; "), cited: cites.join("; "), claim, sentiment: mentions.includes(brand) ? (r() < 0.8 ? "Positive" : "Neutral") : "" });
  }

  // Site pages (Search Console + crawl)
  const P = (url: string, title: string, h1: string, words: number, kw: string, vol: number, pos: number, extra: Partial<Row> = {}): Row => {
    const ctr = pos <= 1 ? 0.28 : pos <= 3 ? 0.12 : pos <= 10 ? 0.03 : 0.004;
    const imps = Math.round(vol * (pos <= 20 ? 0.9 : 0.1));
    return { url, title, meta: `${title}. Free shipping over $35.`, h1, words, keyword: kw, volume: vol, position: pos, clicks: Math.round(imps * ctr), impressions: imps, indexable: "Yes", schema: "Yes", internal_links: 6, lcp: 2.1, cls: 0.05, faq: "No", table: "No", answer_first: "No", updated: iso(new Date(end.getTime() - 120 * 86_400_000)), ...extra };
  };
  out.site_pages = [
    P("/", `${brand} | Clean Skincare`, `Skincare that works for sensitive skin`, 420, `${brandWord(orgName)} skincare`, 2400, 1.2, { internal_links: 140 }),
    P("/products/vitamin-c-serum", `Vitamin C Serum for Dark Spots | ${brand}`, "Vitamin C Serum for Dark Spots & Dullness", 640, PLANTED_SEARCH.strikingKeyword, 14800, 7.4, { faq: "Yes" }),
    P("/products/barrier-moisturizer", `Barrier Repair Moisturizer for Sensitive Skin, Fragrance-Free, Ceramides & Squalane | ${brand}`, "Barrier Repair Moisturizer", 520, "moisturizer for sensitive skin", 22200, 14.2, { lcp: 3.1 }),
    P(PLANTED_SEARCH.noindexPage, "The Complete Guide to Vitamin C", "The Complete Guide to Vitamin C", 2400, "how to use vitamin c serum", 9900, 0, { indexable: "No", clicks: 0, impressions: 0 }),
    P(PLANTED_SEARCH.orphanPage, "Niacinamide vs Vitamin C: Which Should You Use?", "Niacinamide vs Vitamin C", 1800, "niacinamide vs vitamin c", 6600, 18.5, { internal_links: 0, table: "Yes" }),
    P("/blogs/journal/dark-spots", "How to Fade Dark Spots", "How to fade dark spots", 380, "how to fade dark spots", 33100, 24, { schema: "No", meta: "" }),
    P("/collections/all", `Shop All | ${brand}`, "Shop All", 120, "clean skincare", 18100, 31, { schema: "No" }),
    P("/pages/skincare-quiz", `Skincare Quiz | ${brand}`, "Take the 60-second skin quiz", 260, "skincare quiz", 5400, 6.1, { lcp: 5.8, cls: 0.31 }),
  ];
  out.keyword_gaps = [
    { keyword: PLANTED_SEARCH.gapKeyword, volume: 12100, competitor: "Lumea Skin", their_position: 3, your_position: 0, intent: "Informational" },
    { keyword: "vitamin c serum for sensitive skin", volume: 8100, competitor: "Lumea Skin", their_position: 5, your_position: 41, intent: "Commercial" },
    { keyword: "best fragrance free moisturizer", volume: 6600, competitor: "Dewpoint", their_position: 4, your_position: 0, intent: "Commercial" },
    { keyword: "does vitamin c serum expire", volume: 2900, competitor: "Glowlab", their_position: 2, your_position: 0, intent: "Informational" },
    { keyword: "ceramide moisturizer", volume: 9900, competitor: "Dewpoint", their_position: 7, your_position: 28, intent: "Commercial" },
  ];
  const pillar = `Vitamin C is the most researched brightening ingredient in skincare, but most serums stop working within weeks of opening. L-ascorbic acid oxidises when it meets air and light, turning the serum orange and cutting its strength. In our 12-month stability tests, a sealed airless pump kept 95% of the vitamin C active, while a dropper bottle lost almost half in 8 weeks. That's why we built ${brand}'s serum around packaging first and formula second. For dark spots, 15% is the sweet spot: strong enough to fade marks in 6 to 8 weeks, gentle enough for daily use on sensitive skin. Higher strengths irritate more without fading spots faster. Use it in the morning under sunscreen, because vitamin C and SPF work better together than either alone. If your serum has turned dark orange or smells metallic, throw it out: it's doing nothing for your skin. You should see brighter skin in 2 weeks and lighter spots by week 6.`;
  const I = (field: string, value: string) => ({ field, value });
  out.brand_inputs = [
    I("Brand", brand), I("Website", domain), I("Category", "Vitamin C and barrier skincare"), I("Hero product", "Vitamin C Serum"),
    I("Target customer", "Women 28–45 with sensitive skin and dark spots, who research ingredients before buying"),
    I("Offer", "Free shipping over $35, 60-day returns"),
    I("Objections", "Vitamin C irritates my skin; serums go off quickly; too expensive vs drugstore; does it actually fade spots"),
    I("Proof points", "4,812 five-star reviews; dermatologist tested; 95% potency after 12 months in testing"),
    I("Competitors", "Lumea Skin; Dewpoint; Glowlab"),
    I("Pillar content", pillar),
    I("Ingredients", "Vitamin C; Niacinamide; Hyaluronic acid; Ceramides; Squalane; Retinol; Azelaic acid"),
    I("Skin concerns", "Dark spots; Dullness; Sensitive skin; Fine lines; Redness; Dryness"),
    I("Skin types", "Dry; Oily; Combination; Sensitive"),
    I("Products", "Vitamin C Serum: Vitamin C, Hyaluronic acid; Barrier Moisturizer: Ceramides, Squalane, Niacinamide"),
    I("Languages", "English"),
    I("Free tools", "Skin quiz"),
    I("User content", "Reviews; Before/after photos"),
    I("Fact: Vitamin C Serum price", "$38"),
    I("Fact: fragrance-free", "Yes"),
    I("Discontinued", PLANTED_SEARCH.discontinued),
  ];
  return out;
}
