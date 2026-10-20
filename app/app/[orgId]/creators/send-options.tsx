import { ActionForm } from "@/components/action-form";
import { CopyButton } from "@/components/copy-button";
import { manualLink } from "@/lib/email/email";
import { recordSent, requestEmailSend } from "./crm-actions";

export type ContactRow = { id: string; creator_id: string; channel: "email" | "instagram" | "whatsapp"; value: string; retired_at: string | null };
export type EmailSendRow = { id: string; approval_id: string; status: string; error: string | null; created_at: string };

const STATUS: Record<string, string> = {
  queued: "Queued", sending: "Sending…", sent: "Sent", delivered: "Delivered", bounced: "Bounced (address didn't work)",
  complained: "Marked as spam: they're now on do-not-contact", failed: "Failed", blocked: "Not sent",
};

/**
 * Every way to send one approved message: email automatically (when set up), Instagram or WhatsApp in one click
 * (their rules don't allow automated cold messages), or any other channel by hand. Then "I sent it" for the manual ones.
 */
export function SendOptions({ orgId, creatorId, approvalId, message, kind, back, contacts, emailOn, sends }: {
  orgId: string; creatorId: string; approvalId: string; message: string; kind: "invitation" | "follow_up" | "reply"; back: string;
  contacts: ContactRow[]; emailOn: boolean; sends: EmailSendRow[];
}) {
  const live = contacts.filter((c) => c.creator_id === creatorId && !c.retired_at);
  const emails = live.filter((c) => c.channel === "email");
  const ig = live.find((c) => c.channel === "instagram");
  const wa = live.find((c) => c.channel === "whatsapp");
  const mine = sends.filter((s) => s.approval_id === approvalId);
  const emailed = mine.some((s) => !["failed", "blocked"].includes(s.status));
  return (
    <div className="mt-3 space-y-3 text-sm">
      {mine.length > 0 && (
        <ul className="space-y-0.5 text-xs">
          {mine.map((s) => <li key={s.id}>Email: <span className="font-medium">{STATUS[s.status] ?? s.status}</span>{s.error ? ` · ${s.error}` : ""}</li>)}
        </ul>
      )}
      {!emailed && emails.length > 0 && emailOn && (
        <ActionForm action={requestEmailSend.bind(null, orgId, approvalId, kind, back)} className="flex flex-wrap items-center gap-2">
          <select name="contact_id" defaultValue={emails[0].id} aria-label="Email address" className="rounded-lg border border-current/20 bg-transparent px-2 py-1.5">
            {emails.map((e) => <option key={e.id} value={e.id}>{e.value}</option>)}
          </select>
          {kind === "invitation" && <input name="subject" maxLength={120} placeholder="Subject (optional)" aria-label="Subject" className="rounded-lg border border-current/20 bg-transparent px-2 py-1.5" />}
          <button className="primary-button">Send by email</button>
        </ActionForm>
      )}
      {!emailed && emails.length > 0 && !emailOn && <p className="text-xs opacity-80">Email sending isn&apos;t switched on yet (Creators → Email settings).</p>}
      <div className="flex flex-wrap items-center gap-2">
        <CopyButton text={message} label="Copy message" />
        {ig && <a className="secondary-button" href={manualLink("instagram", ig.value, message)} target="_blank" rel="noopener noreferrer">Open Instagram DM</a>}
        {wa && <a className="secondary-button" href={manualLink("whatsapp", wa.value, message)} target="_blank" rel="noopener noreferrer">Open WhatsApp</a>}
      </div>
      {!emailed && (
        <ActionForm action={recordSent.bind(null, orgId, creatorId, approvalId)} className="flex flex-wrap items-center gap-2">
          <input type="hidden" name="kind" value={kind === "reply" ? "reply" : kind} />
          <select name="channel" defaultValue={ig ? "instagram" : "tiktok_im"} aria-label="Where you sent it" className="rounded-lg border border-current/20 bg-transparent px-2 py-1.5">
            <option value="tiktok_im">TikTok message</option><option value="creator_marketplace">Creator Marketplace</option>
            <option value="instagram">Instagram</option><option value="email">Email (sent myself)</option><option value="other">Other (e.g. WhatsApp)</option>
          </select>
          <button className="secondary-button">I sent it myself</button>
        </ActionForm>
      )}
      {live.length === 0 && <p className="text-xs opacity-75">Add their email, Instagram or WhatsApp on the Overview tab to send in one click.</p>}
    </div>
  );
}
