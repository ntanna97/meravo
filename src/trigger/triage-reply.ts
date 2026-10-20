import { logger, task } from "@trigger.dev/sdk";
import { withOrg } from "../../lib/db/worker";
import { AiBudgetError, callStructured } from "../../lib/ai";
import type { ClaimIn } from "../../lib/content/hypotheses";
import { buildReplyPrompt, INBOX_VERSION, REPLY_SYSTEM, ReplySchema, triage } from "../../lib/creators/inbox";

type Payload = { suggestionId: string; orgId: string };

// Sorts one creator reply and drafts an answer within the campaign's limits (Haiku), then applies the
// code guardrails (opt-outs always win; over-limit asks go to a person). Never sends anything.
export const triageReply = task({
  id: "triage-reply",
  maxDuration: 90,
  concurrency: { perKey: 3 },
  retry: { maxAttempts: 1 },
  run: async ({ suggestionId, orgId }: Payload, { ctx }) => {
    const input = await withOrg(orgId, async (tx) => {
      const [s] = await tx`select id, status, message_id, creator_id, product_id, campaign_id from public.reply_suggestions where id = ${suggestionId} for update`;
      if (!s || s.status !== "pending") return null;
      await tx`update public.reply_suggestions set status = 'running', run_id = ${ctx.run.id}, version = ${INBOX_VERSION} where id = ${suggestionId}`;
      const [msg] = await tx`select body from public.creator_messages where id = ${s.message_id}`;
      // The campaign: the message's own, else the newest campaign this creator is in for this product.
      const [camp] = await tx`
        select c.commission_pct::float8 as commission_pct, c.max_commission_pct::float8 as max_commission_pct,
               c.flat_fee_usd::float8 as flat_fee_usd, c.max_flat_fee_usd::float8 as max_flat_fee_usd, c.sample_cap
        from public.affiliate_campaigns c
        where c.id = ${s.campaign_id} or (${s.campaign_id}::uuid is null and c.product_id = ${s.product_id}
          and exists (select 1 from public.campaign_creators cc where cc.campaign_id = c.id and cc.creator_id = ${s.creator_id}))
        order by c.created_at desc limit 1`;
      const [product] = await tx`select name from public.products where id = ${s.product_id}`;
      const claims = (await tx`select id, claim_text, status, source_type, true as has_source from public.product_claims where product_id = ${s.product_id}`) as unknown as ClaimIn[];
      const [brand] = await tx`select tone_of_voice, banned_phrases from public.brand_profiles limit 1`;
      const [org] = await tx`select name from public.organizations where id = ${orgId}`;
      const [creator] = await tx`select handle from public.brand_creators where id = ${s.creator_id}`;
      const [rel] = await tx`select preferences from public.creator_relationships where creator_id = ${s.creator_id}`;
      const history = await tx`
        select direction, body, sent_at from public.creator_messages
        where creator_id = ${s.creator_id} and id <> ${s.message_id} order by seq desc limit 8`;
      return { s, msg, camp, product, claims, brand, org, creator, rel, history };
    });
    if (!input) return { skipped: "already handled" };

    try {
      const c = input.camp;
      const terms = {
        commission_pct: c?.commission_pct ?? null, max_commission_pct: c?.max_commission_pct ?? null,
        flat_fee_usd: c?.flat_fee_usd ?? null, max_flat_fee_usd: c?.max_flat_fee_usd ?? null,
      };
      const verified = input.claims.filter((x) => x.status === "verified");
      const ai = await callStructured({
        orgId, feature: "creator_inbox", model: "claude-haiku-5-5", system: REPLY_SYSTEM,
        user: buildReplyPrompt({
          brand: { name: input.org.name, tone: input.brand?.tone_of_voice ?? null },
          product: { name: input.product.name, claims: verified.map((x) => x.claim_text) },
          terms, sampleNote: null,
          history: input.history.reverse().map((h) => ({ who: h.direction === "out" ? "brand" as const : "creator" as const, text: h.body, at: new Date(h.sent_at).toISOString() })),
          reply: input.msg.body, creator: { handle: input.creator.handle, preferences: input.rel?.preferences ?? null },
        }),
        schema: ReplySchema, toolName: "sort_reply", toolDescription: "Sort the creator's reply and draft an answer.",
        maxTokens: 900, runId: ctx.run.id,
      });
      const t = triage(input.msg.body, ai.data, { terms, claims: input.claims, banned: input.brand?.banned_phrases ?? [] });
      await withOrg(orgId, (tx) => tx`
        update public.reply_suggestions set status = 'completed', intent = ${t.intent}, summary = ${ai.data.summary.slice(0, 500)},
          asked_commission_pct = ${ai.data.asked_commission_pct}, asked_fee_usd = ${ai.data.asked_fee_usd},
          shared_preference = ${ai.data.shared_preference ? ai.data.shared_preference.slice(0, 500) : null},
          suggested_reply = ${ai.data.suggested_reply.slice(0, 2000)}, needs_human = ${t.needsHuman}, human_reason = ${t.humanReason},
          over_limit = ${t.overLimit}, guard_status = ${t.guardStatus}, guard_findings = ${tx.json(t.findings as never)},
          model = ${ai.model}, cost_usd = ${ai.costUsd}, completed_at = now()
        where id = ${suggestionId}`);
      logger.log("Reply sorted", { intent: t.intent, needsHuman: t.needsHuman, guard: t.guardStatus });
      return { intent: t.intent };
    } catch (err) {
      const blocked = err instanceof AiBudgetError;
      const message = (err instanceof Error ? err.message : "Unknown error").slice(0, 500);
      await withOrg(orgId, (tx) => tx`
        update public.reply_suggestions set status = ${blocked ? "blocked" : "failed"}, error = ${message}, completed_at = now() where id = ${suggestionId}`).catch(() => undefined);
      if (blocked) return { blocked: message };
      throw err;
    }
  },
});
