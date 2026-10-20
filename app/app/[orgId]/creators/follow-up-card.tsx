import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import { CopyButton } from "@/components/copy-button";
import { inputClass } from "@/lib/ui";
import { KINDS, type FollowUpKind } from "@/lib/creators/followups";
import { approveFollowUp, dismissFollowUp, recordSent, requestFollowUp } from "./crm-actions";
import type { FollowUpRow } from "./follow-up-data";

export type PairApproval = { id: string; creator_id: string; product_id: string; message: string; created_at: string };

/** One creator × product: the suggested follow-up (if any), the drafted message, approval and "I sent it". */
export function FollowUpCard({ orgId, row, back, approvals, sent, showCreator, now }: {
  orgId: string; row: FollowUpRow; back: string; approvals: PairApproval[]; sent: Set<string>; showCreator: boolean; now: number;
}) {
  const s = row.suggestion;
  if (s && row.drafts.some((d) => d.trigger_key === s.trigger_key && d.dismissed_at)) return null; // dismissed for this event
  const recent = (d: FollowUpRow["drafts"][number]) => now - Date.parse(d.created_at) < 14 * 86_400_000;
  const active = s ? row.drafts.find((d) => d.trigger_key === s.trigger_key && !d.dismissed_at) ?? null
    : row.drafts.find((d) => !d.dismissed_at && recent(d)) ?? null;
  const after = active ? approvals.find((a) => a.creator_id === row.creator_id && a.product_id === row.product_id && a.created_at > active.created_at) : undefined;
  if (!s && (!active || (after && sent.has(after.id)))) return null; // nothing current, or already sent
  const approved = after && !sent.has(after.id) ? after : undefined;
  const kind = (active?.kind ?? s?.kind) as FollowUpKind;
  return (
    <article className="rounded-xl border border-current/15 p-4 text-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="font-medium">
          {showCreator && <><Link className="underline" href={`/app/${orgId}/creators/people/${row.creator_id}?tab=conversation`}>@{row.handle}</Link> · </>}
          {row.product}
        </p>
        <span className="rounded-full bg-current/10 px-3 py-0.5 text-xs font-semibold">{KINDS[kind]}</span>
      </div>
      {s && <p className="mt-1 opacity-80">{s.why}</p>}

      {!active && s && (
        <ActionForm action={requestFollowUp.bind(null, orgId, row.creator_id, row.product_id, row.campaign_id, s.kind, s.trigger_key, s.why, back)} className="mt-3">
          <button className="secondary-button">Write this follow-up</button>
        </ActionForm>
      )}
      {active && (active.status === "pending" || active.status === "running") && <p className="mt-3">Writing… a few seconds.</p>}
      {active && (active.status === "failed" || active.status === "blocked") && <p className="mt-3 text-red-800">{active.error}</p>}
      {active?.status === "completed" && active.message && !approved && (
        <>
          {active.guard_findings.length > 0 && (
            <ul className="mt-3 space-y-1">{active.guard_findings.map((g, i) => <li key={i} className={g.level === "block" ? "font-medium text-red-800" : "text-amber-900"}>{g.level === "block" ? "Must fix: " : "Check: "}{g.message}</li>)}</ul>
          )}
          <ActionForm action={approveFollowUp.bind(null, orgId, active.id, back)} className="mt-3 space-y-2">
            <textarea name="message" rows={4} maxLength={4000} defaultValue={active.message} aria-label="Follow-up message" className={inputClass} />
            <button className="primary-button">Approve</button>
          </ActionForm>
          <ActionForm action={dismissFollowUp.bind(null, orgId, active.id, back)} className="mt-2"><button className="text-xs underline opacity-80">Not needed: dismiss</button></ActionForm>
        </>
      )}
      {approved && (
        <div className="mt-3 rounded-lg border border-[var(--accent)]/40 p-3">
          <p className="whitespace-pre-wrap">{approved.message}</p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <CopyButton text={approved.message} label="Copy" />
            <ActionForm action={recordSent.bind(null, orgId, row.creator_id, approved.id)} className="flex items-center gap-2">
              <input type="hidden" name="kind" value="follow_up" />
              <select name="channel" defaultValue="tiktok_im" aria-label="Where you sent it" className="rounded-lg border border-current/20 bg-transparent px-2 py-1.5">
                <option value="tiktok_im">TikTok message</option><option value="creator_marketplace">Creator Marketplace</option><option value="email">Email</option><option value="instagram">Instagram</option><option value="other">Other</option>
              </select>
              <button className="secondary-button">I sent it</button>
            </ActionForm>
          </div>
        </div>
      )}
    </article>
  );
}
