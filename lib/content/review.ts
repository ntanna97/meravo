// No imports on purpose, so the Node unit tests can load this file directly.
// Callers pass TAXONOMY from ./tags.
type Taxonomy = Record<string, Record<string, string>>;

// Expert review rubric. Every review stores RUBRIC_VERSION. If you change what a label MEANS
// (not just its wording), bump the version so old and new reviews can be told apart.
export const RUBRIC_VERSION = 1;

export const CREDENTIALS = {
  esthetician: "Esthetician",
  dermatologist: "Dermatologist / doctor",
  cosmetic_chemist: "Cosmetic chemist",
  creative_strategist: "Creative strategist",
  brand_team: "Brand team",
  other: "Other",
} as const;
export type Credential = keyof typeof CREDENTIALS;

export const DECISIONS = {
  approve: "Looks right",
  correct: "Corrected",
  unusable: "Not usable",
} as const;
export type Decision = keyof typeof DECISIONS;

/** What each label question means, shown next to the review form. */
export const RUBRIC: Record<"hook_type" | "format" | "demo_style" | "cta" | "creator_type" | "tone" | "claim_types", string> = {
  hook_type: "What stops the scroll in the first 2 seconds? Pick the main device, not every one.",
  format: "The overall shape of the video. A GRWM that reviews a product is still GRWM.",
  demo_style: "How the product is SHOWN. If you only hear about it, pick \"No demo\".",
  cta: "The clearest thing viewers are asked to do. Orange-cart / shop link beats a generic \"follow\".",
  creator_type: "Who is speaking, based on bio and script. Only pick a professional if they say so.",
  tone: "How it feels to watch.",
  claim_types: "Every kind of product claim made. Tick \"Medical-sounding\" for cure / treat / heal / disease words.",
};

export const SINGLE_DIMS = ["hook_type", "format", "demo_style", "cta", "creator_type", "tone"] as const;
type SingleDim = (typeof SINGLE_DIMS)[number];

export type ReviewInput = {
  decision: Decision;
  hook_type: string | null;
  format: string | null;
  demo_style: string | null;
  cta: string | null;
  creator_type: string | null;
  tone: string | null;
  claim_types: string[];
  mentions_price: boolean | null;
  has_discount: boolean | null;
  note: string | null;
};

type FormLike = { get(name: string): unknown; getAll(name: string): unknown[] };

const inDim = (tax: Taxonomy, dim: string, v: unknown): string | null => {
  const s = typeof v === "string" ? v : "";
  return tax[dim] && Object.prototype.hasOwnProperty.call(tax[dim], s) ? s : null;
};

/**
 * Turn the submitted review form into a clean row. Unknown values are rejected, never stored.
 * For "approve" and "unusable" the database fills the labels itself, so only the note matters.
 */
export function parseReviewForm(f: FormLike, tax: Taxonomy): { ok: true; value: ReviewInput } | { ok: false; error: string } {
  const decisionRaw = String(f.get("decision") ?? "");
  if (!Object.prototype.hasOwnProperty.call(DECISIONS, decisionRaw)) return { ok: false, error: "Pick a decision." };
  const decision = decisionRaw as Decision;
  const noteRaw = String(f.get("note") ?? "").trim();
  const note = noteRaw ? noteRaw.slice(0, 1000) : null;

  const empty: ReviewInput = {
    decision, hook_type: null, format: null, demo_style: null, cta: null, creator_type: null, tone: null,
    claim_types: [], mentions_price: null, has_discount: null, note,
  };
  if (decision !== "correct") return { ok: true, value: empty };

  const singles = {} as Record<SingleDim, string | null>;
  for (const d of SINGLE_DIMS) {
    const v = inDim(tax, d, f.get(d));
    if (!v) return { ok: false, error: `Pick a value for "${d.replace("_", " ")}".` };
    singles[d] = v;
  }
  const claim_types = Array.from(new Set(f.getAll("claim_types").map((c) => inDim(tax, "claim_types", c)).filter((c): c is string => !!c))).sort();
  const bool = (k: string) => f.get(k) === "on" || f.get(k) === "true";
  return {
    ok: true,
    value: { ...empty, ...singles, claim_types, mentions_price: bool("mentions_price"), has_discount: bool("has_discount") },
  };
}

/** Plain-English summary of what an expert changed, e.g. "hook, format". */
export function describeChanges(changed: string[]): string {
  const names: Record<string, string> = {
    hook_type: "hook", format: "format", demo_style: "demo", cta: "call to action", creator_type: "creator",
    tone: "tone", claim_types: "claims", mentions_price: "price mention", has_discount: "discount",
  };
  return changed.map((c) => names[c] ?? c).join(", ");
}
