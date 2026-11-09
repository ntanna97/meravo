import { Suspense } from "react";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { ActionForm } from "@/components/action-form";
import { BrandTabs, ScoreBadge } from "@/components/brand-tabs";
import {
  brandScore,
  BUDGETS,
  CHANNELS,
  type BrandProfile,
} from "@/lib/completeness";
import { inputClass, buttonClass } from "@/lib/ui";
import { saveBrandProfile } from "./actions";

export const metadata = { title: "Brand memory · Meravo" };

function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block">
      <span className="font-medium">{label}</span>
      <span className="mt-0.5 block text-sm opacity-60">{hint}</span>
      <div className="mt-2">{children}</div>
    </label>
  );
}

async function BrandMemory({
  params,
  searchParams,
}: {
  params: Promise<{ orgId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { orgId } = await params;
  const saved = (await searchParams).saved === "1";
  const supabase = await createClient();

  const monthStart = new Date(
    Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1),
  ).toISOString();
  const [
    { data: org, error: orgError },
    { data: profile, error: profileError },
    { data: costs, error: costsError },
  ] = await Promise.all([
    supabase
      .from("organizations")
      .select("id, name")
      .eq("id", orgId)
      .maybeSingle(),
    supabase
      .from("brand_profiles")
      .select("*")
      .eq("org_id", orgId)
      .maybeSingle(),
    supabase
      .from("cost_ledger")
      .select("cost_usd")
      .eq("org_id", orgId)
      .gte("created_at", monthStart),
  ]);
  const aiSpend = (costs ?? []).reduce((sum, r) => sum + Number(r.cost_usd), 0);
  const aiCap = Number(process.env.AI_MONTHLY_CAP_USD ?? "5");
  if ([orgError, profileError, costsError].some(Boolean))
    throw new Error("Could not load this workspace view");
  if (!org) notFound();

  const p = profile as
    | (BrandProfile & { notes: string | null; updated_at: string })
    | null;
  const s = brandScore(p);

  return (
    <>
      <BrandTabs orgId={orgId} orgName={org.name} active="brand" />
      <div className="mt-6 flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">Brand memory</h1>
        <ScoreBadge percent={s.percent} />
      </div>
      <p className="page-summary">
        <strong>{s.percent}% filled in</strong>
        {s.missing.length > 0 ? ` · ${s.missing.length} to go` : ""} · the AI
        reads this before every suggestion, private to you
      </p>
      {s.missing.length > 0 && (
        <p className="mt-2 text-sm text-amber-600">
          Still missing: {s.missing.join(", ")}.
        </p>
      )}
      {saved && <p className="mt-2 text-sm text-emerald-600">Saved.</p>}

      <ActionForm
        action={saveBrandProfile.bind(null, orgId)}
        className="mt-8 space-y-7"
      >
        <Field
          label="Positioning"
          hint="One or two sentences: what makes this brand different?"
        >
          <textarea
            name="positioning"
            rows={3}
            maxLength={1000}
            defaultValue={p?.positioning ?? ""}
            className={inputClass}
            placeholder="Science-backed skincare that's gentle enough for sensitive skin."
          />
        </Field>
        <Field
          label="Target audience"
          hint="Who buys this, and what do they care about?"
        >
          <textarea
            name="target_audience"
            rows={3}
            maxLength={1000}
            defaultValue={p?.target_audience ?? ""}
            className={inputClass}
            placeholder="Women 22–35 with sensitive or acne-prone skin who research ingredients."
          />
        </Field>
        <Field label="Tone of voice" hint="How should content sound?">
          <textarea
            name="tone_of_voice"
            rows={2}
            maxLength={1000}
            defaultValue={p?.tone_of_voice ?? ""}
            className={inputClass}
            placeholder="Warm, honest, a little playful. Never preachy or salesy."
          />
        </Field>
        <Field
          label="Words and phrases to avoid"
          hint="One per line. The AI will never use these, e.g. regulated or off-brand words."
        >
          <textarea
            name="banned_phrases"
            rows={4}
            defaultValue={(p?.banned_phrases ?? []).join("\n")}
            className={inputClass}
            placeholder={"cure\nclinically proven\nmiracle\nanti-aging"}
          />
        </Field>
        <fieldset>
          <legend className="font-medium">Channel priorities</legend>
          <span className="mt-0.5 block text-sm opacity-60">
            Where you sell today or want to grow.
          </span>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            {Object.entries(CHANNELS).map(([v, l]) => (
              <label key={v} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  name="channels"
                  value={v}
                  defaultChecked={p?.channel_priorities.includes(v)}
                />
                {l}
              </label>
            ))}
          </div>
        </fieldset>
        <Field
          label="Monthly growth budget"
          hint="Creators + ads together. A rough range is fine."
        >
          <select
            name="monthly_budget"
            defaultValue={p?.monthly_budget ?? ""}
            className={inputClass}
          >
            <option value="">Choose…</option>
            {Object.entries(BUDGETS).map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </Field>
        <Field
          label="Notes"
          hint="Anything else the AI should know: hero products, past wins, sensitivities."
        >
          <textarea
            name="notes"
            rows={4}
            maxLength={5000}
            defaultValue={p?.notes ?? ""}
            className={inputClass}
          />
        </Field>
        <button className={`${buttonClass} w-full`}>Save brand memory</button>
      </ActionForm>
      <p className="mt-8 rounded-lg border border-current/15 p-4 text-sm">
        <span className="font-medium">AI spend this month:</span> $
        {aiSpend.toFixed(4)} of ${aiCap.toFixed(2)} budget
        <span className="block opacity-60">
          Every AI call and its cost are recorded. Checks pause automatically if
          the budget runs out.
        </span>
      </p>
      {p?.updated_at && (
        <p className="mt-4 text-sm opacity-60">
          Last saved{" "}
          {new Date(p.updated_at).toLocaleString("en-US", {
            timeZone: "America/New_York",
          })}
          . Every change is kept in the history.
        </p>
      )}
    </>
  );
}

export default function BrandPage(props: PageProps<"/app/[orgId]/brand">) {
  return (
    <main id="workspace-content" tabIndex={-1} className="workspace-page">
      <Suspense fallback={<p className="opacity-70">Loading brand memory…</p>}>
        <BrandMemory params={props.params} searchParams={props.searchParams} />
      </Suspense>
    </main>
  );
}
