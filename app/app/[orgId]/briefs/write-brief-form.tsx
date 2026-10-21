import { ActionForm } from "@/components/action-form";
import { inputClass } from "@/lib/ui";
import { requestReferenceBrief } from "./reference-actions";

/** "Write a brief" from these breakdowns. Server component; used on the compare page and a single breakdown. */
export function WriteBriefForm({ orgId, teardownIds, products, isDemo }: { orgId: string; teardownIds: string[]; products: { id: string; name: string }[]; isDemo: boolean }) {
  return (
    <section className="mt-8 rounded-xl border border-current/15 p-5">
      <h2 className="text-lg font-semibold">Turn {teardownIds.length === 1 ? "this breakdown" : `these ${teardownIds.length} breakdowns`} into a brief</h2>
      <p className="mt-1 max-w-3xl text-sm opacity-75">
        Meravo writes one brief with a shot list timed to the second, three hook lines and do&apos;s and don&apos;ts, modelled on {teardownIds.length === 1 ? "this video" : "these videos"} but
        written fresh for your product, using only your verified claims. You get a creator version and an agency version. About 4 cents from your AI budget.
      </p>
      {isDemo ? <p className="mt-3 text-sm opacity-70">Switched off in the demo.</p> : products.length === 0 ? (
        <p className="mt-3 text-sm opacity-70">Add a product first (Products page): the brief needs its facts and claims.</p>
      ) : (
        <ActionForm action={requestReferenceBrief.bind(null, orgId)} className="mt-3 flex flex-wrap items-end gap-3 text-sm">
          {teardownIds.map((id) => <input key={id} type="hidden" name="td" value={id} />)}
          <label className="flex flex-col gap-1"><span className="font-medium">For which product?</span>
            <select name="product_id" required className={inputClass}>{products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
          <button className="primary-button">Write a brief</button>
        </ActionForm>
      )}
    </section>
  );
}
