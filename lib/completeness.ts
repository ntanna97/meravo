// "Missing info" scores: what the AI will need before it can help well.
// Pure functions; used on the Brand page, the product list and product pages.

export type BrandProfile = {
  positioning: string | null;
  target_audience: string | null;
  tone_of_voice: string | null;
  banned_phrases: string[];
  channel_priorities: string[];
  monthly_budget: string | null;
};

export type ProductFacts = {
  category: string | null;
  price_cents: number | null;
  size: string | null;
  ingredients: string | null;
  description: string | null;
  verified_claims: number;
};

type Score = { percent: number; missing: string[] };

function score(checks: [boolean, string][]): Score {
  const missing = checks.filter(([ok]) => !ok).map(([, label]) => label);
  return { percent: Math.round(((checks.length - missing.length) / checks.length) * 100), missing };
}

const filled = (v: string | null | undefined) => !!v && v.trim().length > 0;

export function brandScore(p: BrandProfile | null): Score {
  return score([
    [filled(p?.positioning), "Positioning"],
    [filled(p?.target_audience), "Target audience"],
    [filled(p?.tone_of_voice), "Tone of voice"],
    [(p?.banned_phrases.length ?? 0) > 0, "Words to avoid"],
    [(p?.channel_priorities.length ?? 0) > 0, "Channel priorities"],
    [filled(p?.monthly_budget), "Monthly budget"],
  ]);
}

export function productScore(f: ProductFacts): Score {
  return score([
    [filled(f.category), "Category"],
    [f.price_cents !== null, "Price"],
    [filled(f.size), "Size"],
    [filled(f.ingredients), "Ingredients"],
    [filled(f.description), "Description"],
    [f.verified_claims > 0, "At least one verified claim"],
  ]);
}

export const CHANNELS: Record<string, string> = {
  tiktok_shop: "TikTok Shop",
  amazon: "Amazon",
  shopify_dtc: "Own website (Shopify/DTC)",
  retail: "Retail stores",
  other: "Other",
};

export const BUDGETS: Record<string, string> = {
  under_1k: "Under $1,000 / month",
  "1k_5k": "$1,000–$5,000 / month",
  "5k_20k": "$5,000–$20,000 / month",
  "20k_plus": "Over $20,000 / month",
  unsure: "Not sure yet",
};
