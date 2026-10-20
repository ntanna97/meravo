// USD per 1M tokens. Source: https://platform.claude.com/docs/en/about-claude/pricing (checked 2026-10-19).
// Update here when prices change; every cost in the receipt book is computed from this table.
type Price = { input: number; output: number; provider: "anthropic" | "google"; changes?: { from: string; input: number; output: number } };
export const PRICES: Record<string, Price> = {
  "claude-sonnet-5-5": { input: 2, output: 10, provider: "anthropic" },
  "claude-haiku-5-5": { input: 0.1, output: 0.5, provider: "anthropic" }, // prompts <= 100K tokens
  // Google: https://ai.google.dev/gemini-api/docs/pricing (checked 2026-10-20). Video counts as input;
  // output includes thinking tokens. Google doubles this price on 2027-01-01.
  "gemini-3.8-flash": { input: 0.75, output: 3.75, provider: "google", changes: { from: "2027-01-01", input: 1.5, output: 7.5 } },
};

export function costUsd(model: string, inputTokens: number, outputTokens: number, at: Date = new Date()): number {
  const p = PRICES[model];
  if (!p) throw new Error(`No price on file for model "${model}". Add it to lib/ai/pricing.ts.`);
  const rate = p.changes && at >= new Date(`${p.changes.from}T00:00:00Z`) ? p.changes : p;
  return Number(((inputTokens * rate.input + outputTokens * rate.output) / 1_000_000).toFixed(6));
}

/** Per-brand monthly AI spending cap. Override with AI_MONTHLY_CAP_USD. */
export const monthlyCapUsd = () => Number(process.env.AI_MONTHLY_CAP_USD ?? "5");
