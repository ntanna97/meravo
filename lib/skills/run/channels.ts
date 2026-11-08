// LinkedIn audit, Reddit audit, Google ad extension audit.
import type { Data } from "../registry.ts";
import type { Finding, Row, SkillResult } from "../types.ts";
import { div, fmt, groupBy, num, slope, str } from "../util.ts";
import { empty } from "./measure.ts";

const tone3 = (good: boolean, poor: boolean) => (good ? "Good" : poor ? "Poor" : "Average");
const sumBy = (rs: Row[], k: string) => rs.reduce((a, r) => a + num(r, k), 0);

export function linkedinAudit(d: Data): SkillResult {
  const rows = d.linkedin_campaigns ?? [];
  if (!rows.length) return empty("No LinkedIn data yet.");
  const camps = [...groupBy(rows, (r) => str(r, "campaign")).entries()].map(([name, rs]) => {
    const spend = sumBy(rs, "spend"), imps = sumBy(rs, "impressions"), clicks = sumBy(rs, "clicks"), leads = sumBy(rs, "leads"), opens = sumBy(rs, "form_opens"), qual = sumBy(rs, "qualified");
    const weeks = [...rs].sort((a, b) => (str(a, "week") < str(b, "week") ? -1 : 1)).map((r) => div(num(r, "clicks"), num(r, "impressions")) ?? 0);
    return {
      name, objective: str(rs[0], "objective"), format: str(rs[0], "format") || "Sponsored Content", audience: str(rs[0], "audience"), size: num(rs[0], "audience_size"), fields: num(rs[0], "form_fields"),
      spend, imps, clicks, leads, opens, qual, ctr: div(clicks, imps) ?? 0, cpc: div(spend, clicks), cpl: div(spend, leads), completion: div(leads, opens), qualRate: div(qual, leads),
      ctrTrend: weeks.length > 3 ? slope(weeks) / (weeks.reduce((a, b) => a + b, 0) / weeks.length || 1) : 0,
    };
  });
  const total = camps.reduce((a, c) => a + c.spend, 0);
  const allLeads = camps.reduce((a, c) => a + c.leads, 0);
  const qualTotal = camps.reduce((a, c) => a + c.qual, 0);
  const findings: Finding[] = [];
  for (const c of camps) {
    const textAd = /text/i.test(c.format);
    const ctrGood = textAd ? 0.0003 : 0.005, ctrPoor = textAd ? 0.0001 : 0.003;
    if (c.ctr < ctrPoor) findings.push({ severity: "high", title: `${c.name}: click rate ${fmt(c.ctr, "pct")} is poor for ${c.format}`, detail: `Benchmark is ${fmt(ctrGood, "pct")}+. ${textAd ? "Text ads rarely work for product brands; move this budget to Sponsored Content." : "Refresh the creative and tighten the audience."}`, impact: `${fmt(c.spend / 3, "usd")} a month at risk` });
    if (c.size > 500_000) findings.push({ severity: c.qualRate !== null && c.qualRate < 0.25 ? "high" : "medium", title: `${c.name}: audience is too broad (${fmt(c.size, "num")})`, detail: `The sweet spot is 50K–500K. ${c.qualRate !== null ? `Cheap leads (${fmt(c.cpl, "usd")} each) but only ${fmt(c.qualRate, "pct")} qualify. ` : ""}Add seniority and company-size filters and exclude students, job seekers and unrelated titles.` });
    if (c.completion !== null && c.opens > 20 && c.completion < 0.1) findings.push({ severity: "high", title: `${c.name}: only ${fmt(c.completion, "pct")} finish the lead form`, detail: `${c.fields} fields; forms with 3–4 fields complete at 15–25%. Drop phone and free-text fields, keep LinkedIn's pre-filled name, email, company and title, and one qualifying dropdown.`, impact: `~${Math.round((c.opens * 0.17 - c.leads) / 3)} more leads a month` });
    if (/awareness/i.test(c.objective) && (c.cpc ?? 0) > 10) findings.push({ severity: "medium", title: `${c.name}: paying ${fmt(c.cpc, "usd2")} a click on brand awareness`, detail: "Awareness campaigns buy impressions, so clicks come expensive. If you want leads, switch the objective to lead generation." });
    if (c.ctrTrend < -0.03) findings.push({ severity: "medium", title: `${c.name}: creative is fatiguing`, detail: `Click rate is falling about ${fmt(-c.ctrTrend, "pct")} a week. Swap in new ads; LinkedIn audiences are small, so ads tire faster than on Meta.` });
  }
  const cpl = div(total, allLeads);
  const cplQual = qualTotal ? div(total, qualTotal) : null;
  return {
    summary: `${fmt(total, "usd")} spent over 12 weeks for ${fmt(allLeads, "num")} leads (${fmt(cpl, "usd")} each)${cplQual ? ` and ${fmt(qualTotal, "num")} qualified (${fmt(cplQual, "usd")} each)` : ""}. ${findings.filter((f) => f.severity === "high").length} high-priority fixes, led by: ${findings[0]?.title ?? "none"}.`,
    kpis: [
      { label: "Spend (12 wks)", value: fmt(total, "usd") },
      { label: "Cost per lead", value: fmt(cpl, "usd"), hint: "Benchmark: under $50 good, $50–150 average", tone: (cpl ?? 999) > 150 ? "bad" : (cpl ?? 999) < 50 ? "good" : undefined },
      { label: "Cost per qualified lead", value: fmt(cplQual, "usd") },
      { label: "Form completion", value: fmt(div(allLeads, camps.reduce((a, c) => a + c.opens, 0)), "pct"), hint: "Good: 15%+" },
    ],
    findings: findings.sort((a, b) => ["high", "medium", "low"].indexOf(a.severity) - ["high", "medium", "low"].indexOf(b.severity)),
    blocks: [
      { kind: "table", title: "Campaigns vs LinkedIn benchmarks", columns: [
        { key: "name", label: "Campaign" }, { key: "ctr", label: "CTR", format: "pct" }, { key: "ctrS", label: "CTR status" }, { key: "cpc", label: "CPC", format: "usd2" }, { key: "cpl", label: "CPL", format: "usd" }, { key: "completion", label: "Form completion", format: "pct" }, { key: "qual", label: "Qualified", format: "pct" }],
        rows: camps.map((c) => ({ name: c.name, ctr: c.ctr, ctrS: tone3(c.ctr > (/text/i.test(c.format) ? 0.0003 : 0.005), c.ctr < (/text/i.test(c.format) ? 0.0001 : 0.003)), cpc: c.cpc, cpl: c.cpl, completion: c.completion, qual: c.qualRate })) },
      { kind: "bar", title: "Cost per qualified lead by campaign", format: "usd", items: camps.filter((c) => c.qual > 0).map((c) => ({ label: c.name, value: c.spend / c.qual, sub: `${c.qual} qualified of ${c.leads} leads`, tone: c.spend / c.qual > (cplQual ?? 0) * 1.3 ? "bad" : "good" })) },
      { kind: "table", title: "Audience check", columns: [{ key: "name", label: "Campaign" }, { key: "aud", label: "Targeting" }, { key: "size", label: "Audience size", format: "num" }, { key: "verdict", label: "Size" }],
        rows: camps.map((c) => ({ name: c.name, aud: c.audience, size: c.size, verdict: c.size === 0 ? "–" : c.size < 50_000 ? "Too narrow" : c.size > 500_000 ? "Too broad" : "In range" })) },
    ],
  };
}

const PROMO = /[🔥🚀💥]|\b(BUY NOW|LIMITED|ACT NOW)\b|\d+%\s*OFF|!{2,}/i;
export function redditAudit(d: Data): SkillResult {
  const rows = d.reddit_campaigns ?? [];
  if (!rows.length) return empty("No Reddit data yet.");
  const groups = [...groupBy(rows, (r) => `${str(r, "ad_group")}\u0001${str(r, "community")}`).entries()].map(([k, rs]) => {
    const [ag, community] = k.split("\u0001");
    const spend = sumBy(rs, "spend"), imps = sumBy(rs, "impressions"), clicks = sumBy(rs, "clicks"), conv = sumBy(rs, "conversions");
    const weekly = [...rs].sort((a, b) => (str(a, "week") < str(b, "week") ? -1 : 1)).map((r) => div(num(r, "clicks"), num(r, "impressions")) ?? 0);
    const mid = Math.floor(weekly.length / 2);
    const early = weekly.slice(0, mid), late = weekly.slice(mid);
    const drop = early.length && late.length ? 1 - (late.reduce((a, b) => a + b, 0) / late.length) / (early.reduce((a, b) => a + b, 0) / early.length || 1) : 0;
    return { ag, community, size: num(rs[0], "community_size"), placement: str(rs[0], "placement") || "Feed", headline: str(rs[0], "headline"), bid: str(rs[0], "bid_type"), spend, imps, clicks, conv, ctr: div(clicks, imps) ?? 0, cpc: div(spend, clicks), cpm: (div(spend, imps) ?? 0) * 1000, cpa: div(spend, conv), cvr: div(conv, clicks), drop };
  });
  const total = groups.reduce((a, g) => a + g.spend, 0);
  const acc = div(total, groups.reduce((a, g) => a + g.conv, 0)) ?? 0;
  const findings: Finding[] = [];
  for (const g of groups) {
    const conv = /conversation/i.test(g.placement);
    if (g.size > 5_000_000) findings.push({ severity: "high", title: `${g.community} is too broad (${fmt(g.size / 1e6, "dec")}M members)`, detail: `CTR ${fmt(g.ctr, "pct")}, cost per sale ${fmt(g.cpa, "usd")} vs ${fmt(acc, "usd")} overall. Big general communities soak up spend; move budget to 100K–1M member communities where skincare is the topic.`, impact: `${fmt(Math.max(0, g.spend - g.conv * acc) / 2, "usd")} a month` });
    if (g.size > 0 && g.size < 50_000) findings.push({ severity: "low", title: `${g.community} is small (${fmt(g.size, "num")} members)`, detail: `It converts well (${fmt(g.cvr, "pct")}) but can't scale. Keep it, and group it with similar communities in one ad group.` });
    if (PROMO.test(g.headline)) findings.push({ severity: "high", title: `"${g.headline}" reads like an ad`, detail: "Redditors scroll past (or downvote) obvious promos. Write it like a post: what you made, what you learned, a real result. Example: \"We tested 15% vs 20% vitamin C for 8 weeks. Here's what happened.\"" });
    if (g.bid === "CPM" && g.cpm > 10 && g.ctr < (conv ? 0.005 : 0.002)) findings.push({ severity: "medium", title: `${g.ag}: paying ${fmt(g.cpm, "usd2")} per 1,000 views for a ${fmt(g.ctr, "pct")} click rate`, detail: "Switch to CPC bidding so you only pay when people click." });
    if (g.drop > 0.25) findings.push({ severity: "medium", title: `${g.ag} (${g.community}): creative fatigue`, detail: `Click rate is down ${fmt(g.drop, "pct")} vs the first weeks. Reddit communities see the same ad often; rotate every 2–3 weeks.` });
  }
  return {
    summary: `${fmt(total, "usd")} over 8 weeks across ${groups.length} communities, ${fmt(acc, "usd")} per sale. ${findings.filter((f) => f.severity === "high").length} high-priority issues: the broad general communities and promo-style headlines cost the most.`,
    kpis: [
      { label: "Spend (8 wks)", value: fmt(total, "usd") },
      { label: "CTR", value: fmt(div(groups.reduce((a, g) => a + g.clicks, 0), groups.reduce((a, g) => a + g.imps, 0)), "pct"), hint: "Feed benchmark 0.2–0.5%" },
      { label: "CPC", value: fmt(div(total, groups.reduce((a, g) => a + g.clicks, 0)), "usd2"), hint: "Good: under $1.50" },
      { label: "Cost per sale", value: fmt(acc, "usd") },
    ],
    findings: findings.sort((a, b) => ["high", "medium", "low"].indexOf(a.severity) - ["high", "medium", "low"].indexOf(b.severity)),
    blocks: [
      { kind: "table", title: "Communities", columns: [{ key: "community", label: "Community" }, { key: "size", label: "Members", format: "num" }, { key: "placement", label: "Placement" }, { key: "ctr", label: "CTR", format: "pct" }, { key: "cpm", label: "CPM", format: "usd2" }, { key: "cpc", label: "CPC", format: "usd2" }, { key: "cpa", label: "Cost/sale", format: "usd" }],
        rows: groups.map((g) => ({ community: g.community, size: g.size, placement: g.placement, ctr: g.ctr, cpm: g.cpm, cpc: g.cpc, cpa: g.cpa })) },
      { kind: "bar", title: "Cost per sale by community", format: "usd", items: groups.filter((g) => g.conv > 0).sort((a, b) => (a.cpa ?? 0) - (b.cpa ?? 0)).map((g) => ({ label: g.community, value: g.cpa ?? 0, sub: `${fmt(g.spend, "usd")} · ${g.conv} sales`, tone: (g.cpa ?? 0) > acc * 1.3 ? "bad" : "good" })) },
      { kind: "text", title: "Communities to consider adding", body: ["Mid-sized communities where your product comes up naturally tend to work best (100K–1M members). For a skincare brand, look at ingredient- and concern-focused communities (for example r/30PlusSkinCare, r/AsianBeauty, r/tretinoin). Check each one's size and ad rules in Reddit's planner before adding.", "Exclude general and meme communities, and any community whose rules ban promotion."] },
    ],
  };
}

const NEED: [string, number][] = [["Sitelink", 4], ["Callout", 4], ["Structured snippet", 1], ["Image", 1], ["Price", 1]];
export function extensionAudit(d: Data, today = new Date()): SkillResult {
  const assets = d.google_assets ?? [];
  const campaigns = [...new Set([...(d.google_campaigns ?? []).filter((r) => str(r, "campaign_type") === "Search").map((r) => str(r, "campaign")), ...assets.map((a) => str(a, "campaign"))])];
  if (!campaigns.length) return empty("No Google Ads assets yet.");
  const live = (a: Row) => !/disapproved|removed|paused/i.test(str(a, "status"));
  const typeCtr = new Map([...groupBy(assets.filter(live), (a) => str(a, "type")).entries()].map(([t, rs]) => [t, div(sumBy(rs, "clicks"), sumBy(rs, "impressions")) ?? 0]));
  const thisYear = today.getUTCFullYear();
  const findings: Finding[] = [];
  const coverage = campaigns.map((c) => {
    const mine = assets.filter((a) => str(a, "campaign") === c && live(a));
    const row: Record<string, string | number> = { campaign: c };
    const missing: string[] = [];
    for (const [t, n] of NEED) { const k = mine.filter((a) => str(a, "type") === t).length; row[t] = k >= n ? `✓ ${k}` : k ? `${k} of ${n}` : "✗"; if (k < n) missing.push(t); }
    return { c, row, missing };
  });
  for (const cv of coverage) if (cv.missing.length) findings.push({ severity: cv.missing.includes("Sitelink") ? "high" : "medium", title: `${cv.c} is missing ${cv.missing.join(", ").toLowerCase()}`, detail: cv.missing.includes("Sitelink") ? "Without sitelinks the ad takes up much less space on the page; sitelinks typically lift click rate 10–20%." : "Each missing type is free extra space on the results page." });
  const outdated = assets.filter((a) => {
    const yrs = (str(a, "text").match(/\b20\d\d\b/g) ?? []).map(Number);
    const stale = (today.getTime() - Date.parse(str(a, "updated"))) / 86_400_000 > 365;
    return yrs.some((y) => y < thisYear) || (/sale|summer|winter|spring|black friday|holiday/i.test(str(a, "text")) && stale);
  });
  for (const [text, as] of groupBy(outdated, (a) => str(a, "text"))) findings.push({ severity: "high", title: `Outdated: "${text}"`, detail: `Refers to a past promotion and was last changed ${str(as[0], "updated")}. Still live in ${as.map((a) => str(a, "campaign")).join(", ")}. Remove it or replace it with a current offer.` });
  const weak = assets.filter((a) => live(a) && num(a, "impressions") > 5000 && (div(num(a, "clicks"), num(a, "impressions")) ?? 0) < (typeCtr.get(str(a, "type")) ?? 0) * 0.5 && !outdated.includes(a));
  for (const a of weak) findings.push({ severity: "medium", title: `Weak ${str(a, "type").toLowerCase()}: "${str(a, "text")}"`, detail: `Click rate ${fmt(div(num(a, "clicks"), num(a, "impressions")), "pct")} vs ${fmt(typeCtr.get(str(a, "type")), "pct")} for your other ${str(a, "type").toLowerCase()}s. Replace it with something specific.` });
  for (const a of assets.filter((x) => /disapproved/i.test(str(x, "status")))) findings.push({ severity: "high", title: `Disapproved: ${str(a, "type").toLowerCase()} in ${str(a, "campaign")}`, detail: `"${str(a, "text")}". Check the policy reason in Google Ads (prices must match the landing page exactly).` });
  // New copy: built from the best-performing assets of the same type, adapted per campaign theme
  const best = (t: string) => assets.filter((a) => live(a) && str(a, "type") === t && !outdated.includes(a)).sort((a, b) => (div(num(b, "clicks"), num(b, "impressions")) ?? 0) - (div(num(a, "clicks"), num(a, "impressions")) ?? 0)).map((a) => str(a, "text"));
  const theme = (c: string) => c.split("|").map((x) => x.trim()).find((x) => !/^(nb|brand|search|pmax)$/i.test(x) && !/generic/i.test(x)) ?? "Skincare";
  const write = coverage.flatMap((cv) => cv.missing.flatMap((t) => {
    const th = theme(cv.c);
    if (t === "Sitelink") return [`Shop ${th}`, ...best("Sitelink").slice(0, 3)].slice(0, 4).map((x) => ({ campaign: cv.c, type: t, text: x.slice(0, 25) }));
    if (t === "Callout") return [...best("Callout"), "Cruelty Free", "Ships in 1–2 Days"].slice(0, 4).map((x) => ({ campaign: cv.c, type: t, text: x.slice(0, 25) }));
    if (t === "Structured snippet") return [{ campaign: cv.c, type: t, text: best("Structured snippet")[0] ?? "Types: Serums, Moisturizers, Cleansers" }];
    if (t === "Image") return [{ campaign: cv.c, type: t, text: `Product photo: ${th} (square + landscape)` }];
    return [{ campaign: cv.c, type: t, text: `${th} from $[price] (must match the page)` }];
  }));
  return {
    summary: `${coverage.filter((c) => c.missing.length).length} of ${campaigns.length} search campaigns are missing extension types, ${new Set(outdated.map((a) => str(a, "text"))).size} outdated assets are still live in ${outdated.length} places, and ${weak.length} underperform. Replacements are drafted below from your best-performing assets.`,
    kpis: [
      { label: "Campaigns with gaps", value: `${coverage.filter((c) => c.missing.length).length} of ${campaigns.length}`, tone: coverage.some((c) => c.missing.includes("Sitelink")) ? "bad" : undefined },
      { label: "Outdated assets", value: String(outdated.length) },
      { label: "Weak assets", value: String(weak.length) },
      { label: "New assets drafted", value: String(write.length) },
    ],
    findings: findings.sort((a, b) => ["high", "medium", "low"].indexOf(a.severity) - ["high", "medium", "low"].indexOf(b.severity)),
    blocks: [
      { kind: "table", title: "Coverage by campaign", note: "✓ = enough of that type (4 sitelinks, 4 callouts, 1 of the rest).", columns: [{ key: "campaign", label: "Campaign" }, ...NEED.map(([t]) => ({ key: t, label: t }))], rows: coverage.map((c) => c.row) },
      { kind: "table", title: "Asset performance", columns: [{ key: "campaign", label: "Campaign" }, { key: "type", label: "Type" }, { key: "text", label: "Asset" }, { key: "ctr", label: "CTR", format: "pct" }, { key: "updated", label: "Last changed" }, { key: "status", label: "Status" }],
        rows: assets.map((a) => ({ campaign: str(a, "campaign"), type: str(a, "type"), text: str(a, "text"), ctr: div(num(a, "clicks"), num(a, "impressions")), updated: str(a, "updated"), status: str(a, "status") })) },
      { kind: "table", title: "Drafted replacements (check facts, then upload)", columns: [{ key: "campaign", label: "Campaign" }, { key: "type", label: "Type" }, { key: "text", label: "Text" }], rows: write },
      { kind: "text", title: "Rollout order", body: ["1. Remove outdated and disapproved assets today. 2. Add sitelinks to campaigns with none. 3. Fill callouts and snippets. 4. Swap the weakest assets. Check results after 2 weeks: Google needs that long to rotate new assets in."] },
    ],
    downloads: [{ name: "New assets (Google Ads Editor)", filename: "new-assets.csv", rows: write.map((w) => ({ Campaign: w.campaign, "Asset type": w.type, Text: w.text })) }],
  };
}
