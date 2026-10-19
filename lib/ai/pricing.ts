// USD per 1M tokens. Source: https://platform.claude.com/docs/en/about-claude/pricing (checked 2026-10-19).
// Update here when prices change; every cost in the receipt book is computed from this table.
export const PRICES: Record<string, { input: number; output: number; provider: "anthropic" | "google" }> = {
  "claude-sonnet-5-5": { input: 2, output: 10, provider: "anthropic" },
  "claude-haiku-5-5": { input: 0.1, output: 0.5, provider: "anthropic" }, // prompts <= 100K tokens
};

export function costUsd(model: string, inputTokens: number, outputTokens: number): number {
  const p = PRICES[model];
  if (!p) throw new Error(`No price on file for model "${model}". Add it to lib/ai/pricing.ts.`);
  return Number(((inputTokens * p.input + outputTokens * p.output) / 1_000_000).toFixed(6));
}

/** Per-brand monthly AI spending cap. Override with AI_MONTHLY_CAP_USD. */
export const monthlyCapUsd = () => Number(process.env.AI_MONTHLY_CAP_USD ?? "5");
