import { ActionForm } from "@/components/action-form";
import { inputClass } from "@/lib/ui";
import { INTENTS, type Intent } from "@/lib/creators/inbox";
import { addReply, approveReply, markStage, savePreference, suggestAgain } from "../../crm-actions";

export type InboundRow = { id: string; product_id: string; channel: string; body: string; sent_at: string };
export type SuggestionRow = {
  id: string; message_id: string; status: string; intent: Intent | null; summary: string | null; asked_commission_pct: number | null;
  asked_fee_usd: number | null; shared_preference: string | null; suggested_reply: string | null; needs_human: boolean | null;
  human_reason: string | null; guard_status: string | null; guard_findings: { level: string; message: string }[]; error: string | null;
};

const CHANNELS: [string, string][] = [["tiktok_im", "TikTok message"], ["creator_marketplace", "TikTok Creator Marketplace"], ["email", "Email"], ["instagram", "Instagram"], ["other", "Other"]];
const TONE: Partial<Record<Intent, string>> = {
  interested: "bg-emerald-700 text-white", wants_sample: "bg-emerald-700 text-white", opt_out: "bg-red-700 text-white",
  needs_human: "bg-amber-200 text-amber-950", different_terms: "bg-amber-100 text-amber-950", declined: "bg-current/10",
};
const when = (s: string) => new Date(s).toLocaleString("en-US", { timeZone: "America/New_York", dateStyle: "medium", timeStyle: "short" });

/** Paste a reply → Meravo sorts it and suggests an answer within the campaign's limits. */
export function InboxSection({
  orgId, creatorId, handle, dnc, products, inbound, suggestions, stageOf,
}: {
  orgId: string; creatorId: string; handle: string; dnc: boolean; products: { id: string; name: string }[];
  inbound: InboundRow[]; suggestions: SuggestionRow[]; stageOf: Map<string, string>;
}) {
  const name = new Map(products.map((p) => [p.id, p.name]));
  return (
    <div className="mt-4 space-y-5">
      {products.length > 0 && (
        <details className="rounded-xl border border-current/15 p-4" open={inbound.length === 0}>
          <summary className="cursor-pointer font-medium">Paste @{handle}&apos;s reply</summary>
          <ActionForm action={addReply.bind(null, orgId, creatorId)} className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
            <label className="flex flex-col gap-1"><span className="font-medium">About</span>
              <select name="product_id" defaultValue={products[0].id} className={inputClass}>{products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
            <label className="flex flex-col gap-1"><span className="font-medium">Where they replied</span>
              <select name="channel" defaultValue="tiktok_im" className={inputClass}>{CHANNELS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
            <label className="flex flex-col gap-1 sm:col-span-2"><span className="font-medium">Their message</span>
              <textarea name="body" required rows={4} maxLength={4000} className={inputClass} /></label>
            <div className="sm:col-span-2"><button className="primary-button">Save and suggest an answer</button>
              <span className="ml-3 text-xs opacity-75">Sorting a reply costs under a cent.</span></div>
          </ActionForm>
        </details>
      )}

      {inbound.map((m) => {
        const s = suggestions.find((x) => x.message_id === m.id) ?? null;
        const working = s?.status === "pending" || s?.status === "running";
        const stage = stageOf.get(m.product_id) ?? null;
        return (
          <article key={m.id} className="rounded-xl border border-current/15 p-5 text-sm">
            <p className="text-xs opacity-75">{when(m.sent_at)} · {name.get(m.product_id) ?? "product"} · {m.channel.replace(/_/g, " ")}</p>
            <blockquote className="mt-2 whitespace-pre-wrap border-l-2 border-current/30 pl-3">{m.body}</blockquote>

            {working && <p className="mt-3">Sorting… a few seconds.</p>}
            {s && (s.status === "failed" || s.status === "blocked") && <p className="mt-3 text-red-800">{s.error}</p>}
            {(!s || s.status === "failed" || s.status === "blocked") && !working && (
              <ActionForm action={suggestAgain.bind(null, orgId, creatorId, m.id)} className="mt-3"><button className="secondary-button">{s ? "Suggest again" : "Suggest an answer"}</button></ActionForm>
            )}

            {s?.status === "completed" && s.intent && (
              <div className="mt-4 space-y-3">
                <p className="flex flex-wrap items-center gap-2">
                  <span className={`rounded-full px-3 py-0.5 text-xs font-semibold ${TONE[s.intent] ?? "bg-current/10"}`}>{INTENTS[s.intent]}</span>
                  {s.summary && <span>{s.summary}</span>}
                </p>
                {s.intent === "opt_out" && <p className="font-medium text-red-800">Added to your do-not-contact list. Meravo won&apos;t write to @{handle} again. An owner can undo this on the Overview tab if it was a mistake.</p>}
                {s.needs_human && <p className="rounded-lg bg-amber-100 px-3 py-2 text-amber-950"><span className="font-semibold">A person should decide: </span>{s.human_reason}</p>}
                {(s.asked_commission_pct !== null || s.asked_fee_usd !== null) && (
                  <p>They asked for: {[s.asked_commission_pct !== null ? `${Number(s.asked_commission_pct)}% commission` : null, s.asked_fee_usd !== null ? `$${Number(s.asked_fee_usd)} fee` : null].filter(Boolean).join(" and ")}</p>
                )}
                {s.shared_preference && (
                  <div className="flex flex-wrap items-center gap-2">
                    <span><span className="opacity-80">They shared: </span>&ldquo;{s.shared_preference}&rdquo;</span>
                    <ActionForm action={savePreference.bind(null, orgId, creatorId, s.id)}><button className="secondary-button">Save to their record</button></ActionForm>
                  </div>
                )}
                {s.guard_findings.length > 0 && (
                  <ul className="space-y-1">{s.guard_findings.map((g, i) => <li key={i} className={g.level === "block" ? "font-medium text-red-800" : "text-amber-900"}>{g.level === "block" ? "Must fix: " : "Check: "}{g.message}</li>)}</ul>
                )}
                {s.intent !== "opt_out" && !dnc && s.suggested_reply && (
                  <ActionForm action={approveReply.bind(null, orgId, creatorId, s.id)} className="space-y-2">
                    <label className="flex flex-col gap-1"><span className="font-medium">Suggested answer (edit freely)</span>
                      <textarea name="message" rows={5} maxLength={4000} defaultValue={s.suggested_reply} className={inputClass} /></label>
                    <button className="primary-button">Approve this answer</button>
                    <span className="ml-3 text-xs opacity-75">Then copy it from &ldquo;Approved message&rdquo; above, send it yourself and press &ldquo;I sent it&rdquo;.</span>
                  </ActionForm>
                )}
                {!dnc && (s.intent === "interested" || s.intent === "wants_sample") && stage !== "accepted" && (
                  <ActionForm action={markStage.bind(null, orgId, creatorId, m.product_id, "accepted")}><button className="secondary-button">Mark as accepted</button></ActionForm>
                )}
                {s.intent === "declined" && stage !== "declined" && (
                  <ActionForm action={markStage.bind(null, orgId, creatorId, m.product_id, "declined")}><button className="secondary-button">Mark as declined</button></ActionForm>
                )}
              </div>
            )}
          </article>
        );
      })}
    </div>
  );
}
