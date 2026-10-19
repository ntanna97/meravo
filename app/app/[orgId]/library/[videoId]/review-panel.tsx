import { ActionForm } from "@/components/action-form";
import { buttonClass, inputClass } from "@/lib/ui";
import { label, TAXONOMY } from "@/lib/content/tags";
import { CREDENTIALS, DECISIONS, describeChanges, RUBRIC, SINGLE_DIMS } from "@/lib/content/review";
import { submitReview } from "@/app/app/[orgId]/review/actions";

export type Labels = {
  hook_type: string | null; format: string | null; demo_style: string | null; cta: string | null;
  creator_type: string | null; tone: string | null; claim_types: string[]; mentions_price: boolean | null; has_discount: boolean | null;
};
export type ReviewRow = Labels & {
  id: string; decision: string; reviewer_name: string | null; credential: string | null; rubric_version: number;
  changed_fields: string[]; note: string | null; created_at: string;
};

const DIM_NAMES: Record<string, string> = {
  hook_type: "Hook", format: "Format", demo_style: "Demo", cta: "Call to action", creator_type: "Creator", tone: "Tone",
};

/** The form an expert uses to approve, correct or reject the labels. */
export function ReviewForm({
  orgId, videoId, current, hasAi, goNext,
}: { orgId: string; videoId: string; current: Labels | null; hasAi: boolean; goNext: boolean }) {
  return (
    <ActionForm action={submitReview.bind(null, orgId, videoId)} className="mt-3 rounded-xl border border-current/15 p-4 text-sm">
      {goNext && <input type="hidden" name="then" value="next" />}
      <div className="grid gap-4 sm:grid-cols-2">
        {SINGLE_DIMS.map((d) => (
          <label key={d} className="flex flex-col gap-1">
            <span className="font-medium">{DIM_NAMES[d]}</span>
            <select name={d} defaultValue={current?.[d] ?? ""} className={inputClass}>
              <option value="" disabled>Choose…</option>
              {Object.entries(TAXONOMY[d]).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
            <span className="text-xs opacity-60">{RUBRIC[d]}</span>
          </label>
        ))}
      </div>
      <fieldset className="mt-4">
        <legend className="font-medium">Claims made</legend>
        <p className="text-xs opacity-60">{RUBRIC.claim_types}</p>
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-2">
          {Object.entries(TAXONOMY.claim_types).map(([k, v]) => (
            <label key={k} className="flex items-center gap-2">
              <input type="checkbox" name="claim_types" value={k} defaultChecked={current?.claim_types.includes(k)} /> {v}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="mt-4 flex flex-wrap gap-x-6 gap-y-2">
        <label className="flex items-center gap-2"><input type="checkbox" name="mentions_price" defaultChecked={!!current?.mentions_price} /> Mentions price</label>
        <label className="flex items-center gap-2"><input type="checkbox" name="has_discount" defaultChecked={!!current?.has_discount} /> Mentions a discount / code</label>
      </div>
      <label className="mt-4 flex flex-col gap-1">
        <span className="font-medium">Note (optional)</span>
        <textarea name="note" maxLength={1000} rows={2} className={inputClass} placeholder="Why you changed it, or anything the AI should learn." />
      </label>
      <div className="mt-4 flex flex-wrap gap-3">
        {hasAi && (
          <button name="decision" value="approve" className={buttonClass} title="The AI's labels are right. Your picks above are ignored.">
            ✓ AI got it right
          </button>
        )}
        <button name="decision" value="correct" className={buttonClass}>Save my corrections</button>
        <button name="decision" value="unusable" className="rounded-lg border border-current/30 px-4 py-2.5 font-medium" title="Not a beauty video, spam, or can't tell. Left out of What works.">
          Not usable
        </button>
      </div>
      <p className="mt-2 text-xs opacity-50">
        Saving never overwrites anything. Each review is added to the history below, and the newest one counts.
        {goNext ? " You'll go straight to the next video in the queue." : ""}
      </p>
    </ActionForm>
  );
}

/** Every review this brand made of this video, newest first. */
export function ReviewHistory({ reviews }: { reviews: ReviewRow[] }) {
  if (reviews.length === 0) return <p className="mt-2 text-sm opacity-60">No expert has reviewed this video yet.</p>;
  return (
    <ol className="mt-2 divide-y divide-current/10 rounded-xl border border-current/15 text-sm">
      {reviews.map((r, i) => (
        <li key={r.id} className={`px-4 py-3 ${i > 0 ? "opacity-60" : ""}`}>
          <span className="font-medium">{DECISIONS[r.decision as keyof typeof DECISIONS] ?? r.decision}</span>
          {r.decision === "correct" && r.changed_fields.length > 0 && <span> · changed {describeChanges(r.changed_fields)}</span>}
          <span className="opacity-70">
            {" "}· {r.reviewer_name ?? "Former reviewer"}
            {r.credential ? ` (${CREDENTIALS[r.credential as keyof typeof CREDENTIALS] ?? r.credential})` : ""}
            {" "}· {new Date(r.created_at).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })} · rubric v{r.rubric_version}
            {i === 0 ? " · current" : " · replaced"}
          </span>
          {r.note && <p className="mt-1">&ldquo;{r.note}&rdquo;</p>}
        </li>
      ))}
    </ol>
  );
}

/** Small "AI said X" hint next to a label the expert changed. */
export function aiWas(dim: keyof typeof DIM_NAMES, ai: Labels | null, now: Labels) {
  if (!ai || ai[dim as keyof Labels] === now[dim as keyof Labels]) return null;
  return `AI said ${label(dim as keyof typeof TAXONOMY, ai[dim as keyof Labels] as string | null)}`;
}
