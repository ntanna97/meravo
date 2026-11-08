// Google Ads skills: wasted spend, search-term mining, keyword cannibalization, Quality Score, full audit.
import type { Data } from "../registry.ts";
import type { Finding, Row, SkillResult } from "../types.ts";
import { cpa, div, fmt, groupBy, num, roas, str, sum, totals } from "../util.ts";

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
const month = (x: number, days = 90) => (x / days) * 30;

// ---- n-gram waste ------------------------------------------------------------------------------
export function ngramWaste(terms: Row[], accountCpa: number) {
  // Words that appear in a search converting at a healthy CPA are never safe negatives.
  const safe = new Set<string>();
  for (const t of terms) {
    if (num(t, "conversions") > 0 && num(t, "cost") / num(t, "conversions") <= accountCpa * 1.5) for (const w of norm(str(t, "term")).split(" ")) safe.add(w);
    // A word you bid on as a keyword is a "pause this keyword" decision, never a negative.
    for (const w of norm(str(t, "keyword")).split(" ")) safe.add(w);
  }
  const grams = new Map<string, { cost: number; conv: number; clicks: number; terms: Set<string> }>();
  for (const t of terms) {
    const words = norm(str(t, "term")).split(" ").filter(Boolean);
    const seen = new Set<string>();
    for (let n = 1; n <= 2; n++)
      for (let i = 0; i + n <= words.length; i++) seen.add(words.slice(i, i + n).join(" "));
    for (const g of seen) {
      const e = grams.get(g) ?? { cost: 0, conv: 0, clicks: 0, terms: new Set() };
      e.cost += num(t, "cost"); e.conv += num(t, "conversions"); e.clicks += num(t, "clicks"); e.terms.add(str(t, "term"));
      grams.set(g, e);
    }
  }
  const stop = new Set(["for", "the", "a", "to", "of", "and", "near", "me", "is", "what", "best", "how", "make"]);
  const out = [...grams.entries()]
    .filter(([g, e]) => !g.split(" ").every((w) => stop.has(w) || safe.has(w)) && e.cost >= Math.max(40, accountCpa * 0.75) && (e.conv === 0 || e.cost / e.conv > accountCpa * 4))
    .map(([g, e]) => ({ gram: g, cost: e.cost, conv: e.conv, clicks: e.clicks, terms: [...e.terms] }))
    .sort((a, b) => b.cost - a.cost);
  // Greedy cover: biggest first (two-word patterns win ties, they're safer), and keep a pattern only if it
  // catches at least one search the patterns already picked don't.
  out.sort((x, y) => y.cost - x.cost || y.gram.split(" ").length - x.gram.split(" ").length);
  const covered = new Set<string>();
  return out.filter((g) => {
    if (g.terms.every((t) => covered.has(t))) return false;
    g.terms.forEach((t) => covered.add(t));
    return true;
  });
}

/** Monthly waste the negatives would remove: each covered search counted once, credited for any sales it made. */
export function negativesCover(terms: Row[], grams: ReturnType<typeof ngramWaste>, accCpa: number) {
  const covered = new Set(grams.flatMap((g) => g.terms));
  const rows = terms.filter((t) => covered.has(str(t, "term")));
  return month(rows.reduce((a, t) => a + Math.max(0, num(t, "cost") - num(t, "conversions") * accCpa), 0));
}

function accountCpaOf(d: Data) {
  return cpa(totals(d.google_campaigns ?? [])) ?? 50;
}

export function wastedSpend(d: Data): SkillResult {
  const terms = d.google_search_terms ?? [];
  const accCpa = accountCpaOf(d);
  const wasteTerms = terms
    .filter((t) => num(t, "cost") >= Math.max(30, accCpa * 0.5) && (num(t, "conversions") === 0 || num(t, "cost") / num(t, "conversions") > accCpa * 3))
    .sort((a, b) => num(b, "cost") - num(a, "cost"));
  const grams = ngramWaste(terms, accCpa);

  // Meta: ads with real spend and no purchases in the last 30 days
  const meta = d.meta_ads ?? [];
  const lastDate = meta.map((r) => str(r, "date")).sort().at(-1) ?? "";
  const cutoff = lastDate ? new Date(new Date(lastDate).getTime() - 29 * 86_400_000).toISOString().slice(0, 10) : "";
  const recent = meta.filter((r) => str(r, "date") >= cutoff);
  const metaCpa = cpa(totals(recent)) ?? 40;
  const metaWaste = [...groupBy(recent, (r) => `${str(r, "ad_set")} › ${str(r, "ad")}`).entries()]
    .map(([k, rs]) => ({ k, set: str(rs[0], "ad_set"), ad: str(rs[0], "ad"), ...totals(rs) }))
    .filter((x) => x.cost > metaCpa * 2 && (x.conversions === 0 || x.cost / x.conversions > metaCpa * 2.2))
    .sort((a, b) => b.cost - a.cost);

  const gWaste = wasteTerms.reduce((a, t) => a + num(t, "cost") - (num(t, "conversions") > 0 ? num(t, "conversions") * accCpa : 0), 0);
  const mWaste = metaWaste.reduce((a, x) => a + x.cost - x.conversions * metaCpa, 0);
  const cover = negativesCover(terms, grams, accCpa);
  const monthly = Math.max(month(gWaste), cover) + mWaste; // Meta window is already 30 days
  const findings: Finding[] = [
    ...grams.slice(0, 5).map((g) => ({
      severity: g.cost > accCpa * 4 ? ("high" as const) : ("medium" as const),
      title: `Add "${g.gram}" as a negative keyword`,
      detail: `${g.terms.length} search ${g.terms.length === 1 ? "term contains" : "terms contain"} it (${g.terms.slice(0, 3).join("; ")}${g.terms.length > 3 ? "…" : ""}). ${fmt(g.cost, "usd")} spent, ${g.conv} conversions.`,
      impact: `${fmt(month(g.cost), "usd")} a month`,
    })),
    ...metaWaste.slice(0, 3).map((x) => ({
      severity: "medium" as const,
      title: `Pause or fix the Meta ad "${x.ad}" in ${x.set}`,
      detail: `${fmt(x.cost, "usd")} in the last 30 days for ${x.conversions} purchases (account average ${fmt(metaCpa, "usd")} per purchase).`,
      impact: `${fmt(x.cost - x.conversions * metaCpa, "usd")} a month`,
    })),
  ];
  return {
    summary: `About ${fmt(monthly, "usd")} a month is going to searches and ads that don't convert. The quickest fix is ${grams.length} negative keywords, which cover ${fmt(cover, "usd")} of it.`,
    kpis: [
      { label: "Wasted per month", value: fmt(monthly, "usd"), tone: "bad", hint: "Google search terms + Meta ads" },
      { label: "Search terms to exclude", value: String(wasteTerms.length), hint: `${fmt(gWaste, "usd")} over 90 days` },
      { label: "Negative keywords", value: String(grams.length), hint: "Word patterns that never convert" },
      { label: "Meta ads to review", value: String(metaWaste.length), hint: "Last 30 days" },
    ],
    findings,
    blocks: [
      { kind: "bar", title: "Wasted spend by word pattern (90 days)", format: "usd", items: grams.slice(0, 10).map((g) => ({ label: `"${g.gram}"`, value: g.cost, sub: `${g.terms.length} ${g.terms.length === 1 ? "term" : "terms"} · ${g.conv} conv.`, tone: "bad" })) },
      { kind: "table", title: "Search terms spending without converting", columns: [
        { key: "term", label: "Search term" }, { key: "campaign", label: "Campaign" }, { key: "clicks", label: "Clicks", format: "num" },
        { key: "cost", label: "Cost", format: "usd" }, { key: "conversions", label: "Conv.", format: "num" }], rows: wasteTerms.map((t) => ({ ...t })), limit: 15 },
      { kind: "table", title: "Meta ads with spend and few purchases (last 30 days)", columns: [
        { key: "set", label: "Ad set" }, { key: "ad", label: "Ad" }, { key: "cost", label: "Spend", format: "usd" }, { key: "conversions", label: "Purchases", format: "num" }],
        rows: metaWaste.map((x) => ({ set: x.set, ad: x.ad, cost: x.cost, conversions: x.conversions })) },
    ],
    downloads: [
      { name: "Negative keywords (Google Ads Editor format)", filename: "negative-keywords.csv", rows: grams.map((g) => ({ Campaign: "", "Ad group": "", Keyword: `"${g.gram}"`, "Criterion Type": "Negative Phrase" })) },
      { name: "Search terms to exclude (exact)", filename: "exclude-search-terms.csv", rows: wasteTerms.map((t) => ({ Campaign: str(t, "campaign"), "Ad group": str(t, "ad_group"), Keyword: `[${str(t, "term")}]`, "Criterion Type": "Negative Exact" })) },
    ],
  };
}

// ---- Search term mining --------------------------------------------------------------------------
const THEMES: [string, RegExp][] = [
  ["Vitamin C / dark spots", /vitamin c|dark spot/],
  ["Niacinamide", /niacinamide/],
  ["Moisturizers", /moistur/],
  ["Hyaluronic acid", /hyaluronic/],
  ["Brand", /^$/],
];
export function mineTerms(d: Data) {
  const terms = d.google_search_terms ?? [];
  const keywords = new Set((d.google_keywords ?? []).map((k) => norm(str(k, "keyword"))));
  for (const t of terms) keywords.add(norm(str(t, "keyword")));
  const accCpa = accountCpaOf(d);
  const merged = [...groupBy(terms, (t) => norm(str(t, "term"))).entries()].map(([term, rs]) => ({ term, ...totals(rs), rows: rs }));
  return merged
    .filter((t) => !t.rows.some((r) => /brand/i.test(str(r, "campaign"))) && !keywords.has(t.term) && t.conversions >= 3 && (cpa(t) ?? Infinity) <= accCpa * 1.1)
    .map((t) => {
      const c = cpa(t)!;
      const cvrv = t.conversions / t.clicks;
      const theme = THEMES.find(([, re]) => re.test(t.term))?.[0] ?? "Other";
      return {
        term: t.term, theme, clicks: t.clicks, cost: t.cost, conversions: t.conversions, cpa: c,
        monthlyClicks: Math.round(month(t.clicks) * 1.4), // own keyword usually wins more impressions than a broad match did
        estCpa: c * 1.05,
        bid: Math.min(accCpa * cvrv, (t.cost / t.clicks) * 1.3),
        match: t.conversions >= 8 ? "Exact" : "Phrase",
        from: t.rows.map((r) => `${str(r, "match_type")} via "${str(r, "keyword")}"`).join("; "),
      };
    })
    .sort((a, b) => b.conversions - a.conversions);
}
export function searchTermMining(d: Data): SkillResult {
  const accCpa = accountCpaOf(d);
  const picks = mineTerms(d);
  const extraConv = picks.reduce((a, p) => a + month(p.conversions) * 0.3, 0);
  const themes = [...groupBy(picks, (p) => p.theme).entries()];
  return {
    summary: picks.length
      ? `${picks.length} searches already convert at or below your ${fmt(accCpa, "usd")} average CPA but aren't keywords yet. Adding them gives you control of bids and ad copy, worth roughly ${Math.round(extraConv)} more conversions a month.`
      : "No converting search terms are missing from your keywords right now.",
    kpis: [
      { label: "New keywords to add", value: String(picks.length) },
      { label: "Their CPA today", value: fmt(div(picks.reduce((a, p) => a + p.cost, 0), picks.reduce((a, p) => a + p.conversions, 0)), "usd"), hint: `Account ${fmt(accCpa, "usd")}` },
      { label: "Est. monthly clicks", value: fmt(picks.reduce((a, p) => a + p.monthlyClicks, 0), "num") },
      { label: "Est. extra conversions", value: `+${Math.round(extraConv)}/mo`, tone: "good", hint: "From tighter ads and bids (30% uplift assumption)" },
    ],
    findings: picks.slice(0, 5).map((p) => ({
      severity: "medium",
      title: `Add "${p.term}" as ${p.match === "Exact" ? "an exact" : "a phrase"} match keyword`,
      detail: `Currently matched ${p.from}. ${p.conversions} conversions at ${fmt(p.cpa, "usd")} each. Start the bid at ${fmt(p.bid, "usd2")}.`,
      impact: `~${p.monthlyClicks} clicks a month`,
    })),
    blocks: [
      ...themes.map(([theme, ps]) => ({
        kind: "table" as const, title: `Theme: ${theme}`, columns: [
          { key: "term", label: "Search term" }, { key: "conversions", label: "Conv. (90d)", format: "num" as const }, { key: "cpa", label: "CPA", format: "usd" as const },
          { key: "monthlyClicks", label: "Est. clicks/mo", format: "num" as const }, { key: "match", label: "Match type" }, { key: "bid", label: "Starting bid", format: "usd2" as const }],
        rows: ps.map((p) => ({ term: p.term, conversions: p.conversions, cpa: p.cpa, monthlyClicks: p.monthlyClicks, match: p.match, bid: p.bid })),
      })),
      { kind: "text", title: "How bids are set", body: [
        `Starting bid = your average CPA (${fmt(accCpa, "usd")}) × the term's own conversion rate, capped at 30% above what you pay per click today.`,
        "Volume assumes an exact keyword wins about 40% more impressions than the broad match that found the term.",
      ] },
    ],
    downloads: [{ name: "Keywords to add (Google Ads Editor)", filename: "new-keywords.csv", rows: picks.map((p) => ({ Campaign: "", "Ad group": p.theme, Keyword: p.match === "Exact" ? `[${p.term}]` : `"${p.term}"`, "Max CPC": p.bid.toFixed(2) })) }],
  };
}

// ---- Keyword cannibalization ---------------------------------------------------------------------
export function cannibalization(d: Data) {
  const terms = d.google_search_terms ?? [];
  const byTerm = [...groupBy(terms, (t) => norm(str(t, "term"))).entries()].filter(([, rs]) => new Set(rs.map((r) => `${str(r, "campaign")}|${str(r, "ad_group")}`)).size > 1);
  const conflicts = byTerm.map(([term, rs]) => {
    const paths = rs.map((r) => ({ campaign: str(r, "campaign"), ad_group: str(r, "ad_group"), keyword: str(r, "keyword"), match: str(r, "match_type"), cost: num(r, "cost"), clicks: num(r, "clicks"), conversions: num(r, "conversions"), cpa: num(r, "conversions") ? num(r, "cost") / num(r, "conversions") : null }));
    const winner = [...paths].sort((a, b) => (a.cpa ?? Infinity) - (b.cpa ?? Infinity))[0];
    const losers = paths.filter((p) => p !== winner);
    const extra = losers.reduce((a, p) => a + (p.cpa === null ? p.cost : Math.max(0, p.cost - p.conversions * (winner.cpa ?? p.cpa))), 0);
    return { term, paths, winner, losers, extra };
  }).sort((a, b) => b.extra - a.extra);
  const kws = d.google_keywords ?? [];
  const dupes = [...groupBy(kws, (k) => norm(str(k, "keyword"))).entries()].filter(([, rs]) => rs.length > 1).map(([kw, rs]) => ({
    kw, rows: rs, sameMatch: new Set(rs.map((r) => str(r, "match_type"))).size < rs.length, campaigns: new Set(rs.map((r) => str(r, "campaign"))).size,
  }));
  return { conflicts, dupes };
}
export function keywordCannibalization(d: Data): SkillResult {
  const { conflicts, dupes } = cannibalization(d);
  const extra = conflicts.reduce((a, c) => a + c.extra, 0);
  return {
    summary: conflicts.length
      ? `${conflicts.length} searches are being fought over by more than one of your campaigns, costing about ${fmt(month(extra), "usd")} a month more than if the best-performing ad group always won. ${dupes.length} keywords are duplicated across ad groups.`
      : "No search terms are triggering more than one of your campaigns.",
    kpis: [
      { label: "Contested searches", value: String(conflicts.length) },
      { label: "Duplicate keywords", value: String(dupes.length) },
      { label: "Extra cost per month", value: fmt(month(extra), "usd"), tone: "bad" },
    ],
    findings: conflicts.slice(0, 5).map((c) => ({
      severity: c.extra > 300 ? "high" : "medium",
      title: `"${c.term}" shows ads from ${c.paths.length} places`,
      detail: `Best: ${c.winner.campaign} › ${c.winner.ad_group} (${fmt(c.winner.cpa, "usd")} CPA). Add [${c.term}] as a negative exact in ${c.losers.map((l) => `${l.campaign} › ${l.ad_group}`).join(" and ")}.`,
      impact: `${fmt(month(c.extra), "usd")} a month`,
    })),
    blocks: [
      { kind: "table", title: "Who wins each contested search", columns: [
        { key: "term", label: "Search term" }, { key: "path", label: "Campaign › ad group (keyword)" }, { key: "cost", label: "Cost", format: "usd" },
        { key: "conversions", label: "Conv.", format: "num" }, { key: "cpa", label: "CPA", format: "usd" }, { key: "role", label: "Keep?" }],
        rows: conflicts.flatMap((c) => c.paths.map((p) => ({ term: c.term, path: `${p.campaign} › ${p.ad_group} (${p.match.toLowerCase()} "${p.keyword}")`, cost: p.cost, conversions: p.conversions, cpa: p.cpa, role: p === c.winner ? "Keep" : "Exclude here" }))) },
      { kind: "table", title: "Keywords that exist in more than one ad group", columns: [
        { key: "kw", label: "Keyword" }, { key: "where", label: "Where" }, { key: "issue", label: "Problem" }],
        rows: dupes.map((x) => ({ kw: x.kw, where: x.rows.map((r) => `${str(r, "campaign")} › ${str(r, "ad_group")} (${str(r, "match_type")})`).join("; "), issue: x.campaigns > 1 ? "Two campaigns bid against each other" : x.sameMatch ? "True duplicate" : "Overlapping match types" })) },
    ],
    downloads: [{ name: "Negatives to stop the overlap", filename: "cannibalization-negatives.csv", rows: conflicts.flatMap((c) => c.losers.map((l) => ({ Campaign: l.campaign, "Ad group": l.ad_group, Keyword: `[${c.term}]`, "Criterion Type": "Negative Exact" }))) }],
  };
}

// ---- Quality Score ------------------------------------------------------------------------------
// Rough CPC multiplier vs a QS 5 keyword (widely used industry approximation, not Google's formula).
const QS_MULT: Record<number, number> = { 1: 5, 2: 2.5, 3: 1.67, 4: 1.25, 5: 1, 6: 0.833, 7: 0.714, 8: 0.625, 9: 0.556, 10: 0.5 };
const COMPONENT_FIX: Record<string, string> = {
  exp_ctr: "Expected CTR: put the keyword in headline 1, add a stronger offer, and split broad ad groups so ads match the search.",
  ad_relevance: "Ad relevance: move this keyword into its own tightly themed ad group and write ads that repeat its exact words.",
  lp_exp: "Landing page: send it to the matching product page (not the homepage), speed up mobile load, and repeat the search's words above the fold.",
};
export function qsRows(d: Data) {
  return (d.google_keywords ?? []).map((k) => {
    const qs = Math.max(1, Math.min(10, Math.round(num(k, "qs"))));
    const parts = (["exp_ctr", "ad_relevance", "lp_exp"] as const).map((c) => ({ c, v: str(k, c) }));
    const below = parts.filter((p) => /below/i.test(p.v));
    const worst = below[0]?.c ?? parts.find((p) => /^average/i.test(p.v))?.c ?? null;
    const target = Math.min(10, Math.max(qs, 7));
    const saving = qs < target ? num(k, "cost") * (1 - QS_MULT[target] / QS_MULT[qs]) : 0;
    return { keyword: str(k, "keyword"), match: str(k, "match_type"), campaign: str(k, "campaign"), ad_group: str(k, "ad_group"), qs, cost: num(k, "cost"), below: below.map((b) => b.c), worst, saving };
  });
}
const COMP_LABEL: Record<string, string> = { exp_ctr: "Expected CTR", ad_relevance: "Ad relevance", lp_exp: "Landing page" };
export function qualityScore(d: Data): SkillResult {
  const rows = qsRows(d).sort((a, b) => b.saving - a.saving);
  const spend = rows.reduce((a, r) => a + r.cost, 0);
  const wqs = div(rows.reduce((a, r) => a + r.qs * r.cost, 0), spend);
  const saving = rows.reduce((a, r) => a + r.saving, 0);
  const byComp = (["exp_ctr", "ad_relevance", "lp_exp"] as const).map((c) => ({ c, n: rows.filter((r) => r.below.includes(c)).length, cost: rows.filter((r) => r.below.includes(c)).reduce((a, r) => a + r.cost, 0) }));
  return {
    summary: `Spend-weighted Quality Score is ${fmt(wqs, "dec")}/10. Lifting the weakest keywords to 7 would cut about ${fmt(month(saving), "usd")} a month off what you pay for the same clicks. The most common drag is ${COMP_LABEL[[...byComp].sort((a, b) => b.cost - a.cost)[0].c].toLowerCase()}.`,
    kpis: [
      { label: "Weighted Quality Score", value: fmt(wqs, "dec"), tone: (wqs ?? 0) >= 7 ? "good" : "bad" },
      { label: "Keywords below 7", value: String(rows.filter((r) => r.qs < 7).length), hint: `of ${rows.length}` },
      { label: "Potential CPC savings", value: `${fmt(month(saving), "usd")}/mo`, tone: "good" },
    ],
    findings: rows.filter((r) => r.saving > 0).slice(0, 5).map((r) => ({
      severity: r.qs <= 4 ? "high" : "medium",
      title: `"${r.keyword}" (${r.match}) in ${r.ad_group}: QS ${r.qs}`,
      detail: r.worst ? COMPONENT_FIX[r.worst] : "All components average: test new ad copy first.",
      impact: `${fmt(month(r.saving), "usd")} a month`,
    })),
    blocks: [
      { kind: "bar", title: "Spend on keywords rated below average, by component", format: "usd", items: byComp.map((b) => ({ label: COMP_LABEL[b.c], value: b.cost, sub: `${b.n} keywords`, tone: "bad" })) },
      { kind: "table", title: "Every keyword, ranked by what fixing it saves", columns: [
        { key: "keyword", label: "Keyword" }, { key: "where", label: "Ad group" }, { key: "qs", label: "QS", format: "num" }, { key: "below", label: "Below average" },
        { key: "cost", label: "Cost (90d)", format: "usd" }, { key: "saving", label: "Save /mo at QS 7", format: "usd" }],
        rows: rows.map((r) => ({ keyword: `${r.keyword} (${r.match})`, where: `${r.campaign} › ${r.ad_group}`, qs: r.qs, below: r.below.map((b) => COMP_LABEL[b]).join(", ") || "–", cost: r.cost, saving: month(r.saving) })) },
      { kind: "text", title: "How savings are estimated", body: ["Uses the common industry rule of thumb for how much less you pay per click at each Quality Score versus QS 5 (for example QS 7 ≈ 29% less, QS 3 ≈ 67% more). Google doesn't publish its exact formula, so treat these as direction and size, not a promise."] },
    ],
  };
}

// ---- Full Google Ads audit ---------------------------------------------------------------------
export function googleAudit(d: Data): SkillResult {
  const camps = [...groupBy(d.google_campaigns ?? [], (r) => str(r, "campaign")).entries()].map(([name, rs]) => ({
    name, type: str(rs[0], "campaign_type"), bid: str(rs[0], "bid_strategy"), ...totals(rs),
    lostBudget: rs.reduce((a, r) => a + num(r, "lost_budget"), 0) / rs.length, days: rs.length,
  }));
  const all = totals(d.google_campaigns ?? []);
  const accCpa = cpa(all) ?? 50;
  const accRoas = roas(all) ?? 0;
  const waste = wastedSpend(d);
  const grams = ngramWaste(d.google_search_terms ?? [], accCpa);
  const termCost = sum(d.google_search_terms ?? [], "cost");
  const wasteShare = div(grams.reduce((a, g) => a + g.cost, 0), termCost) ?? 0;
  const qs = qsRows(d);
  const wqs = div(qs.reduce((a, r) => a + r.qs * r.cost, 0), qs.reduce((a, r) => a + r.cost, 0)) ?? 0;
  const { conflicts } = cannibalization(d);
  const findings: Finding[] = [];
  for (const c of camps) {
    const monthlyConv = (c.conversions / c.days) * 30;
    const r = roas(c) ?? 0;
    if (/maximize clicks/i.test(c.bid)) findings.push({ severity: "high", title: `${c.name} is bidding for clicks, not sales`, detail: `Maximize clicks ignores conversions. ROAS is ${fmt(r, "x")} vs ${fmt(accRoas, "x")} account. Switch to Maximize conversions with a target CPA, or fold its best terms into product campaigns.`, impact: `${fmt(month(c.cost - c.conversions * accCpa, c.days), "usd")} a month above average CPA` });
    if (/target|maximize conv/i.test(c.bid) && monthlyConv < 30) findings.push({ severity: "medium", title: `${c.name} has too few conversions for smart bidding`, detail: `${Math.round(monthlyConv)} a month; Google's bidding needs roughly 30+ to learn reliably. Consider a portfolio strategy with a similar campaign.` });
    if (c.lostBudget > 20 && r > accRoas) findings.push({ severity: "high", title: `${c.name} is profitable but runs out of budget`, detail: `Loses ${Math.round(c.lostBudget)}% of impressions to budget while returning ${fmt(r, "x")}. Move budget here from the weakest campaign.`, impact: `Up to ${fmt(month(c.revenue, c.days) * (c.lostBudget / 100), "usd")} a month more revenue` });
  }
  if (grams.length) findings.push({ severity: wasteShare > 0.1 ? "high" : "medium", title: `${grams.length} negative keywords missing`, detail: `Search terms containing ${grams.slice(0, 4).map((g) => `"${g.gram}"`).join(", ")} have never converted.`, impact: `${fmt(negativesCover(d.google_search_terms ?? [], grams, accCpa), "usd")} a month` });
  if (conflicts.length) findings.push({ severity: "medium", title: `${conflicts.length} searches trigger more than one campaign`, detail: "Your own campaigns bid against each other. See Keyword cannibalization for the negatives." });
  if (wqs < 7) findings.push({ severity: "medium", title: `Quality Score averages ${wqs.toFixed(1)}`, detail: "Below 7 means you pay more per click than competitors with better ads and pages. See Quality Score breakdown." });
  const order = { high: 0, medium: 1, low: 2 };
  findings.sort((a, b) => order[a.severity] - order[b.severity]);
  const score = (x: number) => Math.max(0, Math.min(100, Math.round(x)));
  const areas = [
    { label: "Wasted spend", value: score(100 - wasteShare * 400) },
    { label: "Quality Score", value: score((wqs / 10) * 100) },
    { label: "Bid strategies", value: score(100 - camps.filter((c) => /maximize clicks/i.test(c.bid)).length * 35 - camps.filter((c) => /target|maximize conv/i.test(c.bid) && (c.conversions / c.days) * 30 < 30).length * 15) },
    { label: "Budget allocation", value: score(100 - camps.filter((c) => c.lostBudget > 20 && (roas(c) ?? 0) > accRoas).length * 30) },
    { label: "Keyword structure", value: score(100 - conflicts.length * 15) },
  ];
  const health = Math.round(areas.reduce((a, x) => a + x.value, 0) / areas.length);
  return {
    summary: `Account health ${health}/100. ${findings.filter((f) => f.severity === "high").length} urgent issues; the biggest is "${findings[0]?.title ?? "none"}". ${waste.kpis[0].value} a month is recoverable from non-converting searches alone.`,
    kpis: [
      { label: "Health score", value: `${health}/100`, tone: health >= 75 ? "good" : "bad" },
      { label: "Spend (90d)", value: fmt(all.cost, "usd"), hint: `${fmt(all.conversions, "num")} conversions` },
      { label: "CPA", value: fmt(accCpa, "usd2") },
      { label: "ROAS", value: fmt(accRoas, "x") },
    ],
    findings,
    blocks: [
      { kind: "bar", title: "Health by area (out of 100)", format: "num", items: areas.map((a) => ({ label: a.label, value: a.value, tone: a.value >= 75 ? "good" : a.value < 50 ? "bad" : "muted" })) },
      { kind: "table", title: "Campaigns", columns: [
        { key: "name", label: "Campaign" }, { key: "bid", label: "Bid strategy" }, { key: "cost", label: "Cost", format: "usd" }, { key: "conversions", label: "Conv.", format: "num" },
        { key: "cpa", label: "CPA", format: "usd" }, { key: "roas", label: "ROAS", format: "x" }, { key: "lost", label: "Lost IS (budget)", format: "pct" }],
        rows: camps.map((c) => ({ name: c.name, bid: c.bid, cost: c.cost, conversions: c.conversions, cpa: cpa(c), roas: roas(c), lost: c.lostBudget / 100 })) },
    ],
    downloads: waste.downloads,
  };
}
