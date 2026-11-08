// Synthetic feeds for batch 3 (other platforms, landing pages, creative, competitors, tracking).
import type { Row } from "./types.ts";
import { brandWord, rng } from "./synth.ts";

export const PLANTED_CREATIVE = {
  liBroad: "Salon owners | All titles",
  liForm: "Retail buyers | Lead form",
  liTextAd: "Text ad | Spa managers",
  rdBig: "r/beauty",
  rdSmall: "r/vitamincserum",
  rdPromo: "🔥 50% OFF Serum - BUY NOW 🔥",
  missingSitelinks: "NB | Generic Skincare | Search",
  outdatedAsset: "Summer Glow Sale 2025",
  mismatchPage: "/collections/all",
  slowPage: "/pages/skincare-quiz",
  winningHook: "number",
  gapAngle: "Ingredient science",
  weakCompetitorCta: "Glowlab",
} as const;

const r2 = (x: number) => Math.round(x * 100) / 100;
const iso = (d: Date) => d.toISOString().slice(0, 10);
function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

export function synthesizeCreative(orgId: string, orgName: string, today = new Date()): Record<string, Row[]> {
  const r = rng(hash(orgId + ":creative"));
  const brand = brandWord(orgName).replace(/\b\w/g, (c) => c.toUpperCase());
  const end = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - 1));
  const week = (n: number) => iso(new Date(end.getTime() - n * 7 * 86_400_000));
  const out: Record<string, Row[]> = {};

  // LinkedIn: wholesale / professional partners, weekly rows for 12 weeks
  const LI = [
    { c: PLANTED_CREATIVE.liBroad, obj: "Lead generation", fmt: "Sponsored Content", aud: "Job title contains 'Owner' · Industry: Personal care", size: 1_800_000, spend: 900, ctr: 0.0062, open: 0.22, fields: 4, qual: 0.12, cpcM: 1 },
    { c: PLANTED_CREATIVE.liForm, obj: "Lead generation", fmt: "Sponsored Content", aud: "Buyer, Category Manager · Retail · 200+ employees", size: 120_000, spend: 1100, ctr: 0.0051, open: 0.28, fields: 8, qual: 0.55, cpcM: 1 },
    { c: "Spa directors | Conversation", obj: "Lead generation", fmt: "Sponsored Content", aud: "Spa Director, Wellness Director · Hospitality", size: 85_000, spend: 600, ctr: 0.0068, open: 0.31, fields: 4, qual: 0.48, cpcM: 1 },
    { c: PLANTED_CREATIVE.liTextAd, obj: "Website visits", fmt: "Text Ad", aud: "Spa Manager · Hospitality", size: 140_000, spend: 250, ctr: 0.00008, open: 0, fields: 0, qual: 0, cpcM: 1.6 },
    { c: "Brand awareness | Beauty pros", obj: "Brand awareness", fmt: "Sponsored Content", aud: "Esthetician, Cosmetologist", size: 410_000, spend: 500, ctr: 0.0031, open: 0, fields: 0, qual: 0, cpcM: 2.4 },
  ];
  out.linkedin_campaigns = [];
  for (const c of LI) for (let w = 11; w >= 0; w--) {
    const decay = c.c === PLANTED_CREATIVE.liForm ? 1 - (11 - w) * 0.035 : 1;
    const spend = c.spend * (0.9 + r() * 0.2);
    const cpm = 38 * c.cpcM;
    const imps = Math.round((spend / cpm) * 1000);
    const clicks = Math.round(imps * c.ctr * decay * (0.9 + r() * 0.2));
    const opens = c.obj === "Lead generation" ? Math.round(clicks * (0.78 + c.open * 0.3)) : 0;
    const comp = c.fields === 0 ? 0 : c.fields >= 7 ? 0.07 : c.fields >= 5 ? 0.12 : 0.19;
    const leads = Math.round(opens * comp * (0.9 + r() * 0.2));
    out.linkedin_campaigns.push({ week: week(w), campaign: c.c, objective: c.obj, format: c.fmt, audience: c.aud, audience_size: c.size, spend: r2(spend), impressions: imps, clicks, form_opens: opens, leads, form_fields: c.fields, qualified: Math.round(leads * c.qual) });
  }

  // Reddit: weekly by ad group / community
  const RD = [
    { cmp: "Skincare | Communities", ag: "Skincare enthusiasts", sub: "r/SkincareAddiction", size: 2_400_000, place: "Feed", head: "We spent 2 years on a vitamin C serum that doesn't oxidise. AMA", spend: 380, cpm: 6.5, ctr: 0.0058, cvr: 0.021, fat: false },
    { cmp: "Skincare | Communities", ag: "30+ skincare", sub: "r/30PlusSkinCare", size: 780_000, place: "Conversation", head: "What finally faded my dark spots after 30 (dermatologist-approved routine)", spend: 260, cpm: 7.2, ctr: 0.011, cvr: 0.024, fat: true },
    { cmp: "Skincare | Broad", ag: "General beauty", sub: PLANTED_CREATIVE.rdBig, size: 9_400_000, place: "Feed", head: "The serum everyone on TikTok is talking about", spend: 520, cpm: 11.8, ctr: 0.0016, cvr: 0.007, fat: false },
    { cmp: "Skincare | Broad", ag: "Promo push", sub: "r/MakeupAddiction", size: 4_100_000, place: "Feed", head: PLANTED_CREATIVE.rdPromo, spend: 300, cpm: 10.5, ctr: 0.0014, cvr: 0.006, fat: false },
    { cmp: "Skincare | Niche", ag: "Ingredient nerds", sub: PLANTED_CREATIVE.rdSmall, size: 22_000, place: "Conversation", head: "L-ascorbic acid at 15% vs 20%: what we found testing both", spend: 60, cpm: 9.0, ctr: 0.0095, cvr: 0.03, fat: false },
  ];
  out.reddit_campaigns = [];
  for (const a of RD) for (let w = 7; w >= 0; w--) {
    const late = a.fat ? Math.max(0, (7 - w - 3) / 4) : 0;
    const spend = a.spend * (0.9 + r() * 0.2);
    const imps = Math.round((spend / a.cpm) * 1000);
    const clicks = Math.round(imps * a.ctr * (1 - late * 0.45) * (0.9 + r() * 0.2));
    out.reddit_campaigns.push({ week: week(w), campaign: a.cmp, ad_group: a.ag, community: a.sub, community_size: a.size, placement: a.place, headline: a.head, bid_type: a.place === "Feed" ? "CPM" : "CPC", spend: r2(spend), impressions: imps, clicks, conversions: Math.round(clicks * a.cvr * (0.85 + r() * 0.3)) });
  }

  // Google assets (extensions)
  const camps = ["Brand | Search", "NB | Vitamin C Serum | Search", "NB | Moisturizer | Search", PLANTED_CREATIVE.missingSitelinks];
  const daysAgo = (n: number) => iso(new Date(end.getTime() - n * 86_400_000));
  out.google_assets = [];
  const A = (campaign: string, type: string, text: string, imps: number, ctr: number, updated: number, status = "Eligible") =>
    out.google_assets.push({ campaign, type, text, status, impressions: Math.round(imps), clicks: Math.round(imps * ctr), updated: daysAgo(updated) });
  for (const c of camps.slice(0, 3)) {
    for (const [t, i] of [["Best Sellers", 0.071], ["Shop Serums", 0.064], ["Customer Reviews", 0.058], [PLANTED_CREATIVE.outdatedAsset, 0.021]] as [string, number][]) A(c, "Sitelink", t, 40000 * (0.7 + r() * 0.6), i, t === PLANTED_CREATIVE.outdatedAsset ? 410 : 60);
    for (const t of ["Free Shipping Over $35", "Dermatologist Tested", "Fragrance Free"]) A(c, "Callout", t, 52000 * (0.7 + r() * 0.6), 0.055, 90);
  }
  A(camps[0], "Structured snippet", "Types: Serums, Moisturizers, Cleansers, SPF", 30000, 0.05, 200);
  A(camps[1], "Image", "Serum texture close-up", 26000, 0.062, 45);
  A(camps[1], "Price", "Vitamin C Serum $38 · Moisturizer $32 · Duo $62", 18000, 0.048, 400, "Disapproved");
  A(PLANTED_CREATIVE.missingSitelinks, "Callout", "Shop Now", 21000, 0.019, 500);

  // Landing pages vs the ads that send traffic
  out.landing_pages = [
    { url: "/products/vitamin-c-serum", campaign: "NB | Vitamin C Serum | Search", ad_headline: "Vitamin C Serum for Dark Spots", ad_offer: "Free shipping over $35", page_headline: "Vitamin C Serum for Dark Spots & Dullness", subheadline: "15% L-ascorbic acid, stable for 12 months", cta: "Add to cart: free shipping over $35", cta_above_fold: "Yes", offer_on_page: "Yes", trust_signals: 4, form_fields: 0, mobile_load: 2.1, nav_links: 6, sessions: 18400, mobile_share: 0.72, mobile_cvr: 0.041, desktop_cvr: 0.055 },
    { url: PLANTED_CREATIVE.mismatchPage, campaign: "NB | Generic Skincare | Search", ad_headline: "Fragrance-Free Moisturizer, 20% Off", ad_offer: "20% off first order", page_headline: `Shop All ${brand}`, subheadline: "", cta: "Shop now", cta_above_fold: "No", offer_on_page: "No", trust_signals: 0, form_fields: 0, mobile_load: 3.4, nav_links: 24, sessions: 9600, mobile_share: 0.7, mobile_cvr: 0.006, desktop_cvr: 0.011 },
    { url: "/products/barrier-moisturizer", campaign: "NB | Moisturizer | Search", ad_headline: "Moisturizer for Sensitive Skin", ad_offer: "Free shipping over $35", page_headline: "Barrier Repair Moisturizer", subheadline: "Ceramides + squalane for reactive skin", cta: "Add to cart", cta_above_fold: "Yes", offer_on_page: "No", trust_signals: 2, form_fields: 0, mobile_load: 2.6, nav_links: 8, sessions: 11200, mobile_share: 0.69, mobile_cvr: 0.032, desktop_cvr: 0.044 },
    { url: PLANTED_CREATIVE.slowPage, campaign: "Prospecting | Advantage+", ad_headline: "Find your routine in 60 seconds", ad_offer: "15% off your routine", page_headline: "Take the 60-second skin quiz", subheadline: "Get a routine matched to your skin", cta: "Start the quiz", cta_above_fold: "Yes", offer_on_page: "Yes", trust_signals: 1, form_fields: 9, mobile_load: 5.8, nav_links: 4, sessions: 22800, mobile_share: 0.88, mobile_cvr: 0.009, desktop_cvr: 0.024 },
  ];

  // Ad copy with performance (Meta + Google RSA headlines)
  const COPY: [string, string, string, string, string, number, number][] = [
    // platform, ad, headline, body, cta, ctr, cvr
    ["Meta", "Serum texture UGC", "3 drops. 14 days. Brighter skin.", "Real customers, no filters: 15% vitamin C that doesn't oxidise.", "Shop now", 0.016, 0.026],
    ["Meta", "Before/after carousel", "Dark spots faded in 6 weeks", "4,812 five-star reviews. See the before & after.", "Shop now", 0.014, 0.024],
    ["Meta", "Founder story 30s", "Why I started a skincare brand", "I couldn't find a vitamin C that worked for sensitive skin, so we made one.", "Learn more", 0.009, 0.017],
    ["Meta", "Glow routine reel", "Is your vitamin C actually working?", "If it's turned orange, it's oxidised. Here's how to tell.", "Shop now", 0.013, 0.021],
    ["Meta", "Bestseller bundle static", "Our bestselling duo", "Serum + moisturizer, together for less.", "Shop now", 0.008, 0.019],
    ["Meta", "Free shipping reminder", "Free shipping ends soon", "Free shipping on orders over $35. This week only.", "Shop now", 0.011, 0.028],
    ["Google", "RSA · Vitamin C", "Vitamin C Serum, 15% Strength", "Stable formula, dermatologist tested. Free shipping over $35.", "Shop now", 0.072, 0.045],
    ["Google", "RSA · Vitamin C", "Fade Dark Spots in 6 Weeks", "4,812 five-star reviews. Fragrance-free and gentle.", "Shop now", 0.081, 0.049],
    ["Google", "RSA · Moisturizer", "Moisturizer for Sensitive Skin", "Ceramides + squalane. No fragrance, no fillers.", "Shop now", 0.061, 0.04],
    ["Google", "RSA · Moisturizer", "Official Site", "Shop our full range online today.", "Learn more", 0.038, 0.028],
  ];
  out.ad_copy = COPY.map(([platform, ad, headline, body, cta, ctr, cvr]) => {
    const impressions = Math.round((platform === "Meta" ? 180000 : 60000) * (0.7 + r() * 0.6));
    const clicks = Math.round(impressions * ctr);
    const conversions = Math.round(clicks * cvr);
    return { platform, ad, headline, body, cta, impressions, clicks, conversions, spend: r2(platform === "Meta" ? impressions / 1000 * 14 : clicks * 1.7) };
  });

  // Competitor ads (Meta Ad Library / Google Ads Transparency Center), first and last seen
  const comp: [string, string, string, string, string, number, number][] = [
    // competitor, platform, text, format, cta, first seen (days ago), last seen (days ago; 0 = active)
    ["Lumea Skin", "Meta", "40% off sitewide, today only", "Static", "Shop now", 20, 0],
    ["Lumea Skin", "Meta", "Over 10,000 five-star reviews", "Carousel", "Shop now", 160, 0],
    ["Lumea Skin", "Meta", "Our customers say it changed their skin (real reviews)", "Video", "Shop now", 95, 0],
    ["Lumea Skin", "Meta", "Buy one get one free on serums", "Static", "Shop now", 60, 12],
    ["Dewpoint", "Meta", "Watch Jess's 30-day transformation", "Video", "Shop now", 210, 0],
    ["Dewpoint", "Meta", "Tired of breakouts? This changed everything", "Video", "Learn more", 75, 0],
    ["Dewpoint", "Meta", "Sale ends tonight: 30% off", "Static", "Shop now", 9, 0],
    ["Dewpoint", "Google", "Dewpoint Official Site | Free Returns", "Text", "Shop now", 300, 0],
    [PLANTED_CREATIVE.weakCompetitorCta, "Meta", "Glowlab. Skincare.", "Static", "Learn more", 120, 0],
    [PLANTED_CREATIVE.weakCompetitorCta, "Meta", "New collection out now", "Carousel", "Learn more", 30, 0],
    [PLANTED_CREATIVE.weakCompetitorCta, "Meta", "Dermatologist recommended routine for dry skin", "Video", "Learn more", 140, 0],
    [PLANTED_CREATIVE.weakCompetitorCta, "Google", "Glowlab Skincare | Shop Online", "Text", "Shop now", 250, 0],
  ];
  out.competitor_ads = comp.map(([competitor, platform, text, format, cta, first, last]) => ({ competitor, platform, text, format, cta, first_seen: daysAgo(first), last_seen: daysAgo(last), active: last === 0 ? "Yes" : "No" }));

  // Competitor landing pages (captured fields), plus your own for comparison
  out.competitor_pages = [
    { competitor: "You", url: `https://${brandWord(orgName).replace(/\s+/g, "")}.com`, headline: "Vitamin C Serum for Dark Spots & Dullness", subheadline: "15% L-ascorbic acid, stable for 12 months", cta: "Add to cart", proof: "4,812 reviews; dermatologist tested", objections: "Sensitive skin; oxidation", price_shown: "Yes", guarantee: "No", audience: "People with dark spots" },
    { competitor: "Lumea Skin", url: "https://lumea.example", headline: "Clinically proven results in 4 weeks", subheadline: "The serum 10,000 customers swear by", cta: "Get 40% off now", proof: "10,000+ reviews; press logos; before/afters", objections: "Sensitive skin; returns; how long results take", price_shown: "Yes", guarantee: "60-day money back", audience: "" },
    { competitor: "Dewpoint", url: "https://dewpoint.example", headline: "Clear skin, finally", subheadline: "", cta: "Shop now", proof: "Creator testimonials", objections: "", price_shown: "No", guarantee: "Free returns", audience: "People with breakouts" },
    { competitor: PLANTED_CREATIVE.weakCompetitorCta, url: "https://glowlab.example", headline: "Welcome to Glowlab", subheadline: "Skincare for everyone", cta: "Learn more", proof: "", objections: "", price_shown: "No", guarantee: "No", audience: "" },
  ];

  // Campaign plan for UTMs
  out.campaign_plan = [
    { campaign: "Holiday gift sets", channel: "Meta", objective: "Sales", audience: "Prospecting broad", product: "Gift sets", geo: "US", offer: "20% off", creative: "UGC unboxing", launch: daysAgo(-10), url: "https://shop.example/collections/gifts" },
    { campaign: "Holiday gift sets", channel: "Google", objective: "Sales", audience: "Non-brand gift searches", product: "Gift sets", geo: "US", offer: "20% off", creative: "RSA gifts", launch: daysAgo(-10), url: "https://shop.example/collections/gifts" },
    { campaign: "Vitamin C launch", channel: "TikTok", objective: "Sales", audience: "Skincare interest 25-44", product: "Vitamin C Serum", geo: "US", offer: "", creative: "Texture close-up", launch: daysAgo(-3), url: "https://shop.example/products/vitamin-c-serum" },
    { campaign: "Wholesale partners", channel: "LinkedIn", objective: "Leads", audience: "Spa directors", product: "Pro line", geo: "US+CA", offer: "Free starter kit", creative: "Spa testimonial", launch: daysAgo(-14), url: "https://shop.example/pages/wholesale" },
    { campaign: "Black Friday early access", channel: "Email", objective: "Sales", audience: "VIP customers", product: "All", geo: "US", offer: "30% off", creative: "Email 1 of 3", launch: daysAgo(-12), url: "https://shop.example/pages/black-friday" },
  ];
  return out;
}
