export const inputClass =
  "w-full rounded-lg border border-current/20 bg-transparent px-4 py-2.5 outline-none focus:border-current/60";
export const buttonClass =
  "rounded-lg bg-foreground px-4 py-2.5 font-medium text-background disabled:opacity-50";

export function formatPrice(cents: number | null, currency = "USD") {
  if (cents === null || cents === undefined) return "No price";
  return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(cents / 100);
}

export const SOURCE_LABELS: Record<string, string> = {
  brand_supplied: "Brand-supplied",
  lab_report: "Lab report",
  clinical_study: "Clinical study",
  regulatory: "Regulatory filing",
  other: "Other",
};
