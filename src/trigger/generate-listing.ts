import { logger, task } from "@trigger.dev/sdk";
import { withOrg } from "../../lib/db/worker";
import { AiBudgetError, callStructured } from "../../lib/ai";
import type { ClaimIn } from "../../lib/content/hypotheses";
import { buildListingPrompt, guardListing, LISTING_SYSTEM, ListingSchema, missingForListing } from "../../lib/launch/listing";

type Payload = { draftId: string; orgId: string };

// Writes a TikTok Shop listing draft + two-week launch plan for one product (verified claims only),
// then runs the code safety check. Runs as the one-brand kitchen key; AI through lib/ai.
export const generateListing = task({
  id: "generate-listing",
  maxDuration: 180,
  concurrency: { perKey: 2 },
  retry: { maxAttempts: 1 },
  run: async ({ draftId, orgId }: Payload, { ctx }) => {
    const input = await withOrg(orgId, async (tx) => {
      const [d] = await tx`select id, product_id, status from public.listing_drafts where id = ${draftId} for update`;
      if (!d) throw new Error("Draft not found for this brand");
      if (d.status !== "pending") return null;
      await tx`update public.listing_drafts set status = 'running', run_id = ${ctx.run.id} where id = ${draftId}`;
      const [product] = await tx`
        select name, category, price_cents, currency, size, ingredients, description from public.products where id = ${d.product_id}`;
      const claims = await tx`
        select id, claim_text, status, source_type, true as has_source
        from public.product_claims where product_id = ${d.product_id} order by created_at`;
      const [brand] = await tx`select positioning, target_audience, tone_of_voice, banned_phrases from public.brand_profiles limit 1`;
      return { product, claims: claims as unknown as ClaimIn[], brand };
    });
    if (!input) return { skipped: "already handled" };

    try {
      const p = input.product;
      const product = {
        name: p.name, category: p.category, size: p.size, ingredients: p.ingredients, description: p.description,
        price: p.price_cents === null ? null : `${(p.price_cents / 100).toFixed(2)} ${p.currency}`,
      };
      const verified = input.claims.filter((c) => c.status === "verified");
      const unverified = input.claims.filter((c) => c.status === "unverified").length;
      const banned: string[] = input.brand?.banned_phrases ?? [];
      const brand = input.brand
        ? { positioning: input.brand.positioning, target_audience: input.brand.target_audience, tone_of_voice: input.brand.tone_of_voice, banned_phrases: banned }
        : null;

      const ai = await callStructured({
        orgId,
        feature: "launch_listing",
        model: "claude-sonnet-5-5",
        system: LISTING_SYSTEM,
        user: buildListingPrompt(product, verified, brand, unverified),
        schema: ListingSchema,
        toolName: "write_listing",
        toolDescription: "Write the TikTok Shop listing draft and two-week launch plan.",
        maxTokens: 3500,
        runId: ctx.run.id,
      });
      const g = guardListing(ai.data, verified, banned);
      const missing = missingForListing(product, verified.length);

      await withOrg(orgId, (tx) => tx`
        update public.listing_drafts
        set status = 'completed', listing = ${tx.json(ai.data as never)}, missing = ${tx.json(missing as never)},
            guard_status = ${g.status}, guard_findings = ${tx.json(g.findings as never)},
            model = ${ai.model}, cost_usd = ${ai.costUsd}, completed_at = now()
        where id = ${draftId}`);
      logger.log("Listing drafted", { guard: g.status, missing: missing.length, cost: ai.costUsd });
      return { guard: g.status, costUsd: ai.costUsd };
    } catch (err) {
      const blocked = err instanceof AiBudgetError;
      const message = (err instanceof Error ? err.message : "Unknown error").slice(0, 500);
      await withOrg(orgId, (tx) => tx`
        update public.listing_drafts set status = ${blocked ? "blocked" : "failed"}, error = ${message}, completed_at = now()
        where id = ${draftId}`).catch(() => undefined);
      if (blocked) return { blocked: message };
      throw err;
    }
  },
});
