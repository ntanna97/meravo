import { logger, task } from "@trigger.dev/sdk";
import { withOrg } from "../../lib/db/worker";
import { AiBudgetError, callStructured } from "../../lib/ai";
import {
  bannedWordFindings,
  FACT_CHECK_SYSTEM,
  FactCheckSchema,
  type Finding,
} from "../../lib/ai/fact-check";

type Payload = { checkId: string; orgId: string };

const esc = (s: unknown) => String(s ?? "").replace(/</g, "‹").replace(/>/g, "›"); // keep data inside its tags

// Claude reads one product's facts, claims and the brand memory, and FLAGS problems.
// It never writes product facts. Runs as the one-brand kitchen key; AI goes through lib/ai.
export const factCheck = task({
  id: "fact-check",
  maxDuration: 180,
  concurrency: { perKey: 2 },
  retry: { maxAttempts: 1 },
  run: async ({ checkId, orgId }: Payload, { ctx }) => {
    // 1. Claim the job and gather everything Claude needs (one short transaction).
    const input = await withOrg(orgId, async (tx) => {
      const [check] = await tx`
        select id, product_id, status from public.fact_checks where id = ${checkId} for update`;
      if (!check) throw new Error("Fact check not found for this brand");
      if (check.status !== "pending") return null;
      await tx`update public.fact_checks set status = 'running', run_id = ${ctx.run.id} where id = ${checkId}`;
      const [product] = await tx`
        select name, category, price_cents, currency, size, ingredients, description
        from public.products where id = ${check.product_id}`;
      const claims = await tx`
        select claim_text, source_type, source_url is not null as has_link, source_note, status
        from public.product_claims where product_id = ${check.product_id} order by created_at`;
      const [brand] = await tx`
        select positioning, target_audience, tone_of_voice, banned_phrases
        from public.brand_profiles limit 1`;
      return { product, claims, brand };
    });
    if (!input) return { skipped: "already handled" };
    const { product, claims, brand } = input;

    try {
      const banned: string[] = brand?.banned_phrases ?? [];
      const user = `<product_data>
Name: ${esc(product.name)}
Category: ${esc(product.category) || "(empty)"}
Price: ${product.price_cents === null ? "(empty)" : `${(product.price_cents / 100).toFixed(2)} ${product.currency}`}
Size: ${esc(product.size) || "(empty)"}
Ingredients: ${esc(product.ingredients) || "(empty)"}
Description: ${esc(product.description) || "(empty)"}
Claims:
${claims.length === 0 ? "(none)" : claims
  .map((c, i) => `${i + 1}. "${esc(c.claim_text)}" | status: ${c.status} | source type: ${c.source_type} | source link: ${c.has_link ? "yes" : "no"} | source note: ${esc(c.source_note) || "(none)"}`)
  .join("\n")}
</product_data>

<brand_memory>
Positioning: ${esc(brand?.positioning) || "(empty)"}
Audience: ${esc(brand?.target_audience) || "(empty)"}
Tone: ${esc(brand?.tone_of_voice) || "(empty)"}
Words to avoid: ${banned.length ? banned.map(esc).join("; ") : "(none)"}
</brand_memory>`;

      const ai = await callStructured({
        orgId,
        feature: "fact_check",
        model: "claude-sonnet-5-5",
        system: FACT_CHECK_SYSTEM,
        user,
        schema: FactCheckSchema,
        toolName: "report_findings",
        toolDescription: "Report the fact-sheet check summary and findings.",
        maxTokens: 2500,
        runId: ctx.run.id,
      });

      const ruleFindings = bannedWordFindings(banned, [
        { field: "name", text: product.name },
        { field: "description", text: product.description },
        ...claims.map((c) => ({ field: "claim" as const, text: c.claim_text as string, claim: c.claim_text as string })),
      ]);
      const findings: Finding[] = [...ruleFindings, ...ai.data.findings.map((f) => ({ ...f, source: "ai" as const }))];

      await withOrg(orgId, (tx) => tx`
        update public.fact_checks
        set status = 'completed', summary = ${ai.data.summary}, findings = ${tx.json(findings as never)},
            model = ${ai.model}, cost_usd = ${ai.costUsd}, completed_at = now()
        where id = ${checkId}`);
      logger.log("Fact check done", { findings: findings.length, cost: ai.costUsd });
      return { findings: findings.length, costUsd: ai.costUsd };
    } catch (err) {
      const blocked = err instanceof AiBudgetError;
      const message = (err instanceof Error ? err.message : "Unknown error").slice(0, 500);
      await withOrg(orgId, (tx) => tx`
        update public.fact_checks
        set status = ${blocked ? "blocked" : "failed"}, error = ${message}, completed_at = now()
        where id = ${checkId}`).catch(() => undefined);
      if (blocked) return { blocked: message };
      throw err;
    }
  },
});
