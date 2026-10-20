import { logger, task, tasks } from "@trigger.dev/sdk";
import { withOrg, withWorker } from "../../lib/db/worker";
import { buildEmail, htmlToText, replyToken, stripQuoted, type EmailSettings } from "../../lib/email/email";
import type { triageReply } from "./triage-reply";

const RESEND = "https://api.resend.com";
const appOrigin = () => (process.env.APP_ORIGIN || "https://meravo.vercel.app").replace(/\/$/, "");
const resendKey = () => {
  if (!process.env.RESEND_API_KEY) throw new Error("Email isn't connected in the kitchen yet (RESEND_API_KEY missing).");
  return process.env.RESEND_API_KEY;
};

// Sends ONE approved message by email (Resend), then records it in the message log.
// Refuses do-not-contact creators, a second invitation, and anything over the brand's daily limit.
export const sendEmail = task({
  id: "send-email",
  maxDuration: 60,
  concurrency: { perKey: 1 },
  retry: { maxAttempts: 2 },
  run: async ({ sendId, orgId }: { sendId: string; orgId: string }, { ctx }) => {
    const job = await withOrg(orgId, async (tx) => {
      const [s] = await tx`select * from public.email_sends where id = ${sendId} for update`;
      if (!s || !["queued", "sending"].includes(s.status)) return null;
      const [a] = await tx`select id, creator_id, product_id, campaign_id, message from public.creator_outreach_approvals where id = ${s.approval_id}`;
      const [c] = await tx`select value, retired_at from public.creator_contacts where id = ${s.contact_id}`;
      const [settings] = await tx`select * from public.email_settings where org_id = ${orgId}`;
      const [org] = await tx`select name from public.organizations where id = ${orgId}`;
      const [creator] = await tx`select handle from public.brand_creators where id = ${a.creator_id}`;
      const [rel] = await tx`select status from public.creator_relationships where creator_id = ${a.creator_id}`;
      const [contacted] = await tx`
        select 1 as yes from public.creator_pipeline_events where creator_id = ${a.creator_id} and product_id = ${a.product_id}
          and stage in ('invited', 'replied', 'accepted', 'sample_sent', 'sample_delivered', 'posted', 'measured') limit 1`;
      const [{ today }] = await tx`
        select count(*)::int as today from public.email_sends
        where status in ('sending', 'sent', 'delivered', 'bounced', 'complained') and created_at >= date_trunc('day', now())`;
      const refuse = (why: string) => tx`update public.email_sends set status = 'blocked', error = ${why}, updated_at = now() where id = ${sendId}`.then(() => why);
      if (!settings?.enabled) return { blocked: await refuse("Email sending is switched off.") };
      if (rel?.status === "do_not_contact") return { blocked: await refuse("This creator is on your do-not-contact list.") };
      if (c?.retired_at) return { blocked: await refuse("That email address was removed.") };
      if (s.kind === "invitation" && contacted) return { blocked: await refuse("They were already contacted about this product. Send it as a follow-up instead.") };
      if (today >= settings.daily_limit) return { blocked: await refuse(`Today's limit of ${settings.daily_limit} emails is reached (protects your sender reputation). Try again tomorrow.`) };
      await tx`update public.email_sends set status = 'sending', run_id = ${ctx.run.id}, updated_at = now() where id = ${sendId}`;
      return { s, a, c, settings, org, creator };
    });
    if (!job) return { skipped: "already handled" };
    if ("blocked" in job) return { blocked: job.blocked };

    const { s, a, c, settings, org, creator } = job;
    const email = buildEmail({
      settings: settings as unknown as EmailSettings, brandName: org.name, handle: creator.handle, message: a.message, kind: s.kind, replyToken: s.reply_token,
      unsubscribeUrl: `${appOrigin()}/u/${s.unsubscribe_token}`, subjectHint: s.subject_hint,
    });
    try {
      const res = await fetch(`${RESEND}/emails`, {
        method: "POST",
        headers: { Authorization: `Bearer ${resendKey()}`, "Content-Type": "application/json", "Idempotency-Key": `meravo-${sendId}` },
        body: JSON.stringify({ ...email, to: [c.value], tags: [{ name: "org", value: orgId.replace(/-/g, "") }, { name: "kind", value: s.kind }] }),
        signal: AbortSignal.timeout(20_000),
      });
      const body = (await res.json().catch(() => ({}))) as { id?: string; message?: string };
      if (!res.ok || !body.id) throw new Error(`Resend refused the email (${res.status}${body.message ? `: ${body.message}` : ""})`);
      await withOrg(orgId, async (tx) => {
        await tx`update public.email_sends set status = 'sent', provider_id = ${body.id!}, sent_at = now(), updated_at = now() where id = ${sendId}`;
        await tx`
          insert into public.creator_messages (org_id, creator_id, product_id, campaign_id, approval_id, direction, kind, channel, body, status)
          values (${orgId}, ${a.creator_id}, ${a.product_id}, ${a.campaign_id}, ${a.id}, 'out', ${s.kind}, 'email', ${a.message}, 'sent')`;
      });
      logger.log("Email sent", { kind: s.kind });
      return { sent: true };
    } catch (err) {
      const message = (err instanceof Error ? err.message : "Unknown error").replace(/\S+@\S+/g, "[address]").slice(0, 500);
      await withOrg(orgId, (tx) => tx`update public.email_sends set status = 'failed', error = ${message}, updated_at = now() where id = ${sendId}`).catch(() => undefined);
      throw err;
    }
  },
});

type ResendEvent = { type: string; data: { email_id?: string; to?: string[]; received_for?: string[]; from?: string; subject?: string } };

// Handles a verified Resend webhook: delivery updates, bounces, spam complaints and creator replies.
export const emailEvent = task({
  id: "email-event",
  maxDuration: 60,
  retry: { maxAttempts: 3 },
  run: async ({ event }: { event: ResendEvent }) => {
    const d = event.data ?? {};

    if (event.type === "email.received") {
      const token = replyToken([...(d.received_for ?? []), ...(d.to ?? [])], null);
      if (!token || !d.email_id) return { ignored: "not a reply to Meravo" };
      const [hit] = await withWorker((sql) => sql`select send_id, org_id from public.email_send_by_reply_token(${token})`);
      if (!hit) return { ignored: "unknown reply token" };
      const res = await fetch(`${RESEND}/emails/receiving/${encodeURIComponent(d.email_id)}`, { headers: { Authorization: `Bearer ${resendKey()}` }, signal: AbortSignal.timeout(20_000) });
      if (!res.ok) throw new Error(`Couldn't fetch the reply (${res.status})`);
      const full = (await res.json()) as { text?: string | null; html?: string | null };
      const text = stripQuoted(full.text ?? htmlToText(full.html ?? ""));
      if (!text) return { ignored: "empty reply" };
      const orgId = hit.org_id as string;
      const messageId = await withOrg(orgId, async (tx) => {
        const [s] = await tx`select creator_id, product_id, approval_id from public.email_sends where id = ${hit.send_id}`;
        const [a] = await tx`select campaign_id from public.creator_outreach_approvals where id = ${s.approval_id}`;
        const [m] = await tx`
          insert into public.creator_messages (org_id, creator_id, product_id, campaign_id, direction, kind, channel, body, status)
          values (${orgId}, ${s.creator_id}, ${s.product_id}, ${a?.campaign_id ?? null}, 'in', 'reply', 'email', ${text}, 'received')
          returning id`;
        const [sug] = await tx`insert into public.reply_suggestions (org_id, message_id) values (${orgId}, ${m.id}) returning id`;
        return sug.id as string;
      });
      await tasks.trigger<typeof triageReply>("triage-reply", { suggestionId: messageId, orgId },
        { concurrencyKey: orgId, idempotencyKey: `reply-${messageId}`, tags: [`org_${orgId}`] });
      return { reply: true };
    }

    const status = event.type === "email.delivered" ? "delivered" : event.type === "email.bounced" ? "bounced" : event.type === "email.complained" ? "complained" : null;
    if (!status || !d.email_id) return { ignored: event.type };
    const [hit] = await withWorker((sql) => sql`select send_id, org_id from public.email_send_by_provider_id(${d.email_id!})`);
    if (!hit) return { ignored: "unknown email" };
    await withOrg(hit.org_id as string, async (tx) => {
      const [s] = await tx`select creator_id, status from public.email_sends where id = ${hit.send_id}`;
      // Never move backwards (a late "delivered" after a complaint keeps the complaint).
      if (s.status === "complained" || (s.status === "bounced" && status === "delivered")) return;
      await tx`update public.email_sends set status = ${status}, updated_at = now() where id = ${hit.send_id}`;
      if (status === "complained") await tx`select public.email_suppress(${s.creator_id}, 'Marked our email as spam')`;
    });
    return { status };
  },
});
