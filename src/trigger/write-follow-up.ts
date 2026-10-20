import { logger, task } from "@trigger.dev/sdk";
import { withOrg } from "../../lib/db/worker";
import { AiBudgetError, callStructured } from "../../lib/ai";
import type { ClaimIn } from "../../lib/content/hypotheses";
import { guardOutreach } from "../../lib/creators/outreach";
import { buildFollowUpPrompt, FOLLOWUP_SYSTEM, FOLLOWUP_VERSION, FollowUpSchema, type FollowUpKind } from "../../lib/creators/followups";

type Payload = { draftId: string; orgId: string };

// Words one event-based follow-up (Haiku) and runs the guard. Never sends anything.
export const writeFollowUp = task({
  id: "write-follow-up",
  maxDuration: 90,
  concurrency: { perKey: 3 },
  retry: { maxAttempts: 1 },
  run: async ({ draftId, orgId }: Payload, { ctx }) => {
    const input = await withOrg(orgId, async (tx) => {
      const [d] = await tx`select id, status, creator_id, product_id, campaign_id, kind, why from public.follow_up_drafts where id = ${draftId} for update`;
      if (!d || d.status !== "pending") return null;
      await tx`update public.follow_up_drafts set status = 'running', run_id = ${ctx.run.id}, version = ${FOLLOWUP_VERSION} where id = ${draftId}`;
      const [camp] = d.campaign_id
        ? await tx`select commission_pct::float8 as commission_pct, max_commission_pct::float8 as max_commission_pct, flat_fee_usd::float8 as flat_fee_usd, max_flat_fee_usd::float8 as max_flat_fee_usd from public.affiliate_campaigns where id = ${d.campaign_id}`
        : [null];
      const [product] = await tx`select name from public.products where id = ${d.product_id}`;
      const claims = (await tx`select id, claim_text, status, source_type, true as has_source from public.product_claims where product_id = ${d.product_id}`) as unknown as ClaimIn[];
      const [brand] = await tx`select tone_of_voice, banned_phrases from public.brand_profiles limit 1`;
      const [org] = await tx`select name from public.organizations where id = ${orgId}`;
      const [creator] = await tx`select handle from public.brand_creators where id = ${d.creator_id}`;
      const [rel] = await tx`select preferences from public.creator_relationships where creator_id = ${d.creator_id}`;
      const [brief] = await tx`select brief from public.creator_outreach_approvals where creator_id = ${d.creator_id} and product_id = ${d.product_id} order by seq desc limit 1`;
      const history = await tx`select direction, body, sent_at from public.creator_messages where creator_id = ${d.creator_id} and product_id = ${d.product_id} order by seq desc limit 6`;
      return { d, camp, product, claims, brand, org, creator, rel, brief, history };
    });
    if (!input) return { skipped: "already handled" };

    try {
      const c = input.camp;
      const terms = { commission_pct: c?.commission_pct ?? null, max_commission_pct: c?.max_commission_pct ?? null, flat_fee_usd: c?.flat_fee_usd ?? null, max_flat_fee_usd: c?.max_flat_fee_usd ?? null };
      const termsText = [terms.commission_pct !== null ? `${terms.commission_pct}% commission` : null, terms.flat_fee_usd ? `$${terms.flat_fee_usd} fee` : null].filter(Boolean).join(", ") || "No commission or fee agreed: don't mention money.";
      const ai = await callStructured({
        orgId, feature: "creator_follow_up", model: "claude-haiku-5-5", system: FOLLOWUP_SYSTEM,
        user: buildFollowUpPrompt({
          kind: input.d.kind as FollowUpKind, why: input.d.why ?? "", brand: { name: input.org.name, tone: input.brand?.tone_of_voice ?? null },
          product: { name: input.product.name, claims: input.claims.filter((x) => x.status === "verified").map((x) => x.claim_text) },
          guide: input.brief?.brief ? String(input.brief.brief).slice(0, 1500) : null, terms: termsText,
          creator: { handle: input.creator.handle, preferences: input.rel?.preferences ?? null },
          history: input.history.reverse().map((h) => `${new Date(h.sent_at).toISOString().slice(0, 10)} ${h.direction === "out" ? "Brand" : "Creator"}: ${String(h.body).slice(0, 400)}`),
        }),
        schema: FollowUpSchema, toolName: "write_follow_up", toolDescription: "Write the follow-up message.", maxTokens: 600, runId: ctx.run.id,
      });
      const g = guardOutreach(ai.data.message, { terms, claims: input.claims, banned: input.brand?.banned_phrases ?? [] });
      const findings = g.findings.filter((f) => f.code !== "personal_unchecked" && f.code !== "no_offer");
      const status = findings.some((f) => f.level === "block") ? "blocked" : findings.length ? "flagged" : "ok";
      await withOrg(orgId, (tx) => tx`
        update public.follow_up_drafts set status = 'completed', message = ${ai.data.message.slice(0, 2000)}, guard_status = ${status},
          guard_findings = ${tx.json(findings as never)}, model = ${ai.model}, cost_usd = ${ai.costUsd}, completed_at = now()
        where id = ${draftId}`);
      logger.log("Follow-up written", { kind: input.d.kind, guard: status });
      return { guard: status };
    } catch (err) {
      const blocked = err instanceof AiBudgetError;
      const message = (err instanceof Error ? err.message : "Unknown error").slice(0, 500);
      await withOrg(orgId, (tx) => tx`update public.follow_up_drafts set status = ${blocked ? "blocked" : "failed"}, error = ${message}, completed_at = now() where id = ${draftId}`).catch(() => undefined);
      if (blocked) return { blocked: message };
      throw err;
    }
  },
});
