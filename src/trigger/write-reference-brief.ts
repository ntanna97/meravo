import { logger, task } from "@trigger.dev/sdk";
import { withOrg } from "../../lib/db/worker";
import { AiBudgetError, callStructured } from "../../lib/ai";
import { buildReferencePrompt, guardReference, REFERENCE_BRIEF_SYSTEM, ReferenceBriefSchema, type ClaimIn, type RefIn } from "../../lib/briefs/reference";
import { kindLabel } from "../../lib/teardown/side-by-side";

// Claude writes one brief from 1–4 finished breakdowns for one product. Only VERIFIED claims reach it;
// the code safety check then blocks or flags it. A person approves before it can be shared.
export const writeReferenceBrief = task({
  id: "write-reference-brief",
  maxDuration: 240,
  concurrency: { perKey: 1 },
  retry: { maxAttempts: 1 },
  run: async ({ briefId, orgId }: { briefId: string; orgId: string }, { ctx }) => {
    const input = await withOrg(orgId, async (tx) => {
      const [b] = await tx`select id, product_id, teardown_ids, status from public.reference_briefs where id = ${briefId} for update`;
      if (!b || b.status !== "pending") return null;
      await tx`update public.reference_briefs set status = 'running', run_id = ${ctx.run.id} where id = ${briefId}`;
      const [p] = await tx`select name, category, price_cents, currency, size, ingredients, description from public.products where id = ${b.product_id}`;
      const claims = await tx`
        select id, claim_text, status, source_type,
               (coalesce(trim(source_url), '') <> '' or coalesce(trim(source_note), '') <> '') as has_source
        from public.product_claims where product_id = ${b.product_id} order by created_at`;
      const [brand] = await tx`select positioning, target_audience, tone_of_voice, banned_phrases from public.brand_profiles limit 1`;
      const rows = await tx`
        select id, cohort, competitor_id, ad_id, creator, caption, views::float8 as views, gmv_usd::float8 as gmv_usd,
               engagement_rate::float8 as engagement_rate, duration_s::float8 as duration_s, summary, copy_this, beats, themes, transcript
        from public.creative_teardowns where id = any(${b.teardown_ids}::uuid[]) and status = 'completed'`;
      // Keep the order the brand picked them in (the brief refers to them by number).
      const refs = (b.teardown_ids as string[]).map((id) => rows.find((r) => r.id === id)).filter(Boolean).map((r) => ({
        kind: kindLabel(r as never), creator: r!.creator, caption: r!.caption, views: r!.ad_id ? null : Number(r!.views),
        gmv: Number(r!.gmv_usd) > 0 ? Number(r!.gmv_usd) : null, engagement_rate: r!.engagement_rate, duration_s: r!.duration_s,
        summary: r!.summary, copy_this: r!.copy_this ?? [], beats: r!.beats ?? [], themes: r!.themes ?? {}, transcript: r!.transcript,
      })) as RefIn[];
      return { p, claims: claims as unknown as ClaimIn[], brand, refs };
    });
    if (!input) return { skipped: "already handled" };
    const fail = (status: "failed" | "blocked", message: string) => withOrg(orgId, (tx) => tx`
      update public.reference_briefs set status = ${status}, error = ${message.slice(0, 500)}, completed_at = now() where id = ${briefId}`).catch(() => undefined);
    if (!input.p || !input.refs.length) { await fail("failed", "The product or the breakdowns are no longer there."); return { failed: true }; }

    try {
      const product = {
        name: input.p.name, category: input.p.category, size: input.p.size, ingredients: input.p.ingredients, description: input.p.description,
        price: input.p.price_cents === null ? null : `${(input.p.price_cents / 100).toFixed(2)} ${input.p.currency}`,
      };
      const brand = input.brand ? {
        positioning: input.brand.positioning as string | null, target_audience: input.brand.target_audience as string | null,
        tone_of_voice: input.brand.tone_of_voice as string | null, banned_phrases: (input.brand.banned_phrases as string[] | null) ?? [],
      } : null;
      const ai = await callStructured({
        orgId, feature: "reference_brief", model: "claude-sonnet-5-5", system: REFERENCE_BRIEF_SYSTEM,
        user: buildReferencePrompt({ product, claims: input.claims, brand, refs: input.refs }),
        schema: ReferenceBriefSchema, toolName: "write_brief", toolDescription: "Write one ready-to-film brief modelled on the references.",
        maxTokens: 4000, runId: ctx.run.id,
      });
      const g = guardReference(ai.data, { claims: input.claims, banned: brand?.banned_phrases ?? [], refs: input.refs });
      await withOrg(orgId, (tx) => tx`
        update public.reference_briefs set status = 'completed', title = ${g.brief.title.slice(0, 200)}, brief = ${tx.json(g.brief as never)},
          guard_status = ${g.status}, guard_findings = ${tx.json(g.findings as never)}, claim_ids = ${g.claimIds}::uuid[],
          cost_usd = ${ai.costUsd}, completed_at = now()
        where id = ${briefId}`);
      logger.log("Reference brief written", { guard: g.status, cost: ai.costUsd });
      return { guard: g.status, costUsd: ai.costUsd };
    } catch (err) {
      const msg = err instanceof AiBudgetError ? "This month's AI budget is used up." : err instanceof Error ? err.message : "Unknown error";
      await fail(err instanceof AiBudgetError ? "blocked" : "failed", msg);
      if (err instanceof AiBudgetError) return { blocked: true };
      throw err;
    }
  },
});
