import { ActionForm } from "@/components/action-form";
import { CopyButton } from "@/components/copy-button";
import { inputClass } from "@/lib/ui";
import { approveInvitation, recordSent, requestInvitation } from "../../crm-actions";

export type DraftRow = {
  id: string; campaign_id: string; status: string; message: string | null; fit_reason: string | null; brief_points: string[];
  videos_used: { n: number; caption: string | null; detail: string }[]; guard_status: string | null;
  guard_findings: { level: string; message: string }[]; error: string | null; created_at: string;
};
export type ApprovalRow = { id: string; product_id: string; campaign_id: string | null; message: string; brief: string; created_at: string };
type Campaign = { id: string; name: string; product_id: string; status: string };

const CHANNELS: [string, string][] = [["tiktok_im", "TikTok message"], ["creator_marketplace", "TikTok Creator Marketplace"], ["email", "Email"], ["instagram", "Instagram"], ["other", "Other"]];
const when = (s: string) => new Date(s).toLocaleString("en-US", { timeZone: "America/New_York", dateStyle: "medium", timeStyle: "short" });

/** Per campaign: write → edit → approve → send yourself → record as sent. */
export function OutreachWriter({
  orgId, creatorId, handle, dnc, campaigns, drafts, approvals, contacted, sentApprovals,
}: {
  orgId: string; creatorId: string; handle: string; dnc: boolean; campaigns: Campaign[]; drafts: DraftRow[]; approvals: ApprovalRow[];
  contacted: Set<string>; sentApprovals: Set<string>;
}) {
  if (dnc) return <p className="mt-4 rounded-lg border border-red-700/40 p-4 text-sm">@{handle} is on your do-not-contact list, so Meravo won&apos;t write to them.</p>;
  if (!campaigns.length) return <p className="mt-4 text-sm opacity-80">Add @{handle} to a campaign (Overview tab) to write an invitation.</p>;
  return (
    <div className="mt-4 space-y-6">
      {campaigns.map((c) => {
        const d = drafts.find((x) => x.campaign_id === c.id) ?? null;
        const a = approvals.find((x) => x.product_id === c.product_id) ?? null;
        const writing = d?.status === "pending" || d?.status === "running";
        const already = contacted.has(c.product_id);
        const draftBrief = d?.brief_points?.length ? d.brief_points.map((b) => `- ${b}`).join("\n") : "";
        return (
          <section key={c.id} className="rounded-xl border border-current/15 p-5">
            <div className="flex flex-wrap items-baseline justify-between gap-3">
              <h3 className="font-semibold">{c.name}</h3>
              {!writing && c.status === "active" && (
                <ActionForm action={requestInvitation.bind(null, orgId, c.id, creatorId)}>
                  <button className="secondary-button">{d ? "Write a new version" : "Write invitation"}</button>
                </ActionForm>
              )}
            </div>
            <p className="mt-1 text-xs opacity-75">The AI uses only @{handle}&apos;s real videos, your verified claims and this campaign&apos;s terms. About 2 cents.</p>
            {writing && <p className="mt-3 text-sm">Writing… a few seconds.</p>}
            {d && (d.status === "failed" || d.status === "blocked") && <p className="mt-3 text-sm text-red-800">That didn&apos;t finish: {d.error}</p>}

            {d?.status === "completed" && d.message && (
              <div className="mt-4">
                {d.fit_reason && <p className="text-sm"><span className="opacity-80">Why them: </span>{d.fit_reason}</p>}
                {d.videos_used.length > 0 && (
                  <ul className="mt-2 space-y-1 text-sm">
                    {d.videos_used.map((v, i) => <li key={i}><span className="opacity-80">From their video {v.n}:</span> {v.detail}{v.caption ? <span className="opacity-70"> (&ldquo;{v.caption.slice(0, 90)}&rdquo;)</span> : null}</li>)}
                  </ul>
                )}
                {d.guard_findings.length > 0 && (
                  <ul className="mt-3 space-y-1 text-sm">
                    {d.guard_findings.map((g, i) => (
                      <li key={i} className={g.level === "block" ? "font-medium text-red-800" : "text-amber-900"}>{g.level === "block" ? "Must fix: " : "Check: "}{g.message}</li>
                    ))}
                  </ul>
                )}
                <ActionForm action={approveInvitation.bind(null, orgId, c.id, creatorId, d.id)} className="mt-3 space-y-3 text-sm">
                  <label className="flex flex-col gap-1"><span className="font-medium">Message (edit freely)</span>
                    <textarea name="message" rows={8} maxLength={4000} defaultValue={d.message} className={inputClass} /></label>
                  <label className="flex flex-col gap-1"><span className="font-medium">Brief to share if they say yes</span>
                    <textarea name="brief" rows={5} maxLength={8000} defaultValue={a?.brief ?? draftBrief} className={inputClass} /></label>
                  <button className="primary-button">Approve this message</button>
                  <p className="text-xs opacity-75">Approving re-checks the offer against this campaign&apos;s limits and your words to avoid.</p>
                </ActionForm>
              </div>
            )}

            {a && (
              <div className="mt-5 rounded-lg border border-[var(--accent)]/40 p-4 text-sm">
                <p className="font-medium">Approved message · {when(a.created_at)}</p>
                <p className="mt-2 whitespace-pre-wrap">{a.message}</p>
                <div className="mt-3"><CopyButton text={a.message} label="Copy message" /></div>
                {sentApprovals.has(a.id) ? (
                  <p className="mt-3 text-xs opacity-80">Recorded as sent.</p>
                ) : (
                  <ActionForm action={recordSent.bind(null, orgId, creatorId, a.id)} className="mt-3 flex flex-wrap items-end gap-2">
                    <label className="flex flex-col gap-1"><span className="opacity-80">Where you sent it</span>
                      <select name="channel" defaultValue="tiktok_im" className={inputClass}>{CHANNELS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
                    <input type="hidden" name="kind" value={already ? "follow_up" : "invitation"} />
                    <button className="secondary-button">I sent it</button>
                    <span className="basis-full text-xs opacity-75">
                      Meravo never sends anything. Send it yourself, then press &ldquo;I sent it&rdquo;.{already ? " This counts as a follow-up: they were already contacted about this product." : " This marks them invited."}
                    </span>
                  </ActionForm>
                )}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}
