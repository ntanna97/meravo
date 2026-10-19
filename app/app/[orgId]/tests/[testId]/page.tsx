import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { ActionForm } from "@/components/action-form";
import { buttonClass, inputClass } from "@/lib/ui";
import { METRICS, STATUS_LABEL, type Feasibility, type MetricKey, type Variant } from "@/lib/experiments/plan";
import { approveTestPlan, updateTestPlan } from "../actions";

export const metadata = { title: "Test plan · Meravo" };

const fmt = (n: number) => new Intl.NumberFormat("en-US").format(Math.round(n));
const money = (n: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 2 }).format(n);

const VERDICT = {
  good: { text: "Big enough", cls: "border-emerald-500/40 bg-emerald-500/10", tip: "This test can reliably spot the improvement you care about." },
  borderline: { text: "Borderline", cls: "border-amber-500/40 bg-amber-500/10", tip: "It can only spot an improvement a bit bigger than your target." },
  too_small: { text: "Too small to tell", cls: "border-red-500/40 bg-red-500/10", tip: "A real difference would probably be missed. The result is likely to be \"inconclusive\"." },
} as const;

async function TestPlan({
  params, searchParams,
}: {
  params: Promise<{ orgId: string; testId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { orgId, testId } = await params;
  const sp = await searchParams;
  const supabase = await createClient();
  const [{ data: e }, { data: approval }] = await Promise.all([
    supabase.from("experiments").select("*, products(name), creative_hypotheses(title, hypothesis)").eq("id", testId).eq("org_id", orgId).maybeSingle(),
    supabase.from("experiment_approvals").select("approved_by, accepted_risks, max_spend_usd, manifest_hash, created_at").eq("experiment_id", testId).maybeSingle(),
  ]);
  if (!e) notFound();
  const f = e.feasibility as Feasibility;
  const variants = (e.variants ?? []) as Variant[];
  const steps = (e.setup_steps ?? []) as string[];
  const metric = METRICS[e.primary_metric as MetricKey];
  const draft = e.status === "draft";
  const s = STATUS_LABEL[e.status] ?? STATUS_LABEL.draft;
  const v = f?.verdict ? VERDICT[f.verdict] : null;
  const stops = (f?.warnings ?? []).filter((w) => w.level === "stop");
  const maxSpend = Number(e.daily_budget_per_variant_usd) * e.days * 2;

  return (
    <>
      <p className="text-sm opacity-60">
        <Link href={`/app/${orgId}/tests`} className="underline">← Tests</Link> ·{" "}
        <Link href={`/app/${orgId}/products/${e.product_id}#idea-${e.hypothesis_id}`} className="underline">{e.products?.name}</Link>
      </p>
      <div className="mt-3 flex flex-wrap items-baseline gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">{e.code}: {e.creative_hypotheses?.title}</h1>
        <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${s.cls}`}>{s.text}</span>
      </div>
      <p className="mt-2 opacity-80">{e.creative_hypotheses?.hypothesis}</p>

      {sp.saved === "1" && <p className="mt-4 rounded-lg border border-current/20 px-4 py-2 text-sm">Plan recalculated.</p>}
      {sp.approved === "1" && <p className="mt-4 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-2 text-sm">Approved and locked. Follow the setup steps below in TikTok Ads Manager.</p>}

      {/* ---- Plan inputs ---- */}
      <section className="mt-8 rounded-xl border border-current/15 p-5">
        <h2 className="text-lg font-semibold">The plan</h2>
        <p className="mt-1 text-sm opacity-70">
          Measuring <span className="font-medium">{metric?.label}</span> ({metric?.note}). Both versions get the same budget and audience.
        </p>
        {draft ? (
          <ActionForm action={updateTestPlan.bind(null, orgId, testId)} className="mt-4 grid gap-4 text-sm sm:grid-cols-3">
            <label className="flex flex-col gap-1">
              <span className="font-medium">Daily budget per version ($)</span>
              <input name="daily_budget_per_variant_usd" inputMode="decimal" defaultValue={Number(e.daily_budget_per_variant_usd)} className={inputClass} />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-medium">Days</span>
              <input name="days" inputMode="numeric" defaultValue={e.days} className={inputClass} />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-medium">Start date</span>
              <input name="start_date" type="date" defaultValue={e.start_date ?? ""} className={inputClass} />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-medium">Your current {metric?.label.toLowerCase()} (%)</span>
              <input name="baseline_pct" inputMode="decimal" placeholder="Blank = typical benchmark" defaultValue={e.baseline_rate === null ? "" : Number(e.baseline_rate) * 100} className={inputClass} />
              <span className="text-xs opacity-60">From TikTok Ads Manager or Shop analytics, last 30 days.</span>
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-medium">Cost per 1,000 impressions ($)</span>
              <input name="cpm_usd" inputMode="decimal" defaultValue={Number(e.cpm_usd)} className={inputClass} />
              <span className="text-xs opacity-60">&ldquo;CPM&rdquo; in Ads Manager. $8 is a rough beauty average.</span>
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-medium">Smallest improvement worth spotting (%)</span>
              <input name="target_lift_pct" inputMode="decimal" defaultValue={Number(e.target_lift) * 100} className={inputClass} />
              <span className="text-xs opacity-60">20% means B must beat A by a fifth.</span>
            </label>
            <div className="sm:col-span-3">
              <button className={buttonClass}>Recalculate</button>
            </div>
          </ActionForm>
        ) : (
          <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-3">
            <div><dt className="opacity-60">Daily budget per version</dt><dd className="font-medium">{money(Number(e.daily_budget_per_variant_usd))}</dd></div>
            <div><dt className="opacity-60">Days</dt><dd className="font-medium">{e.days}</dd></div>
            <div><dt className="opacity-60">Start date</dt><dd className="font-medium">{e.start_date ?? "Not set"}</dd></div>
            <div><dt className="opacity-60">Current rate</dt><dd className="font-medium">{e.baseline_rate === null ? "Benchmark" : `${(Number(e.baseline_rate) * 100).toFixed(2)}%`}</dd></div>
            <div><dt className="opacity-60">CPM</dt><dd className="font-medium">{money(Number(e.cpm_usd))}</dd></div>
            <div><dt className="opacity-60">Target improvement</dt><dd className="font-medium">{Math.round(Number(e.target_lift) * 100)}%</dd></div>
          </dl>
        )}
      </section>

      {/* ---- Feasibility ---- */}
      {f?.verdict && v && (
        <section className={`mt-6 rounded-xl border p-5 ${v.cls}`}>
          <h2 className="text-lg font-semibold">Is it big enough? {v.text}</h2>
          <p className="mt-1 text-sm">{v.tip}</p>
          <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-4">
            <div><dt className="opacity-60">Total budget (both)</dt><dd className="font-medium">{money(f.totalSpendUsd)}</dd></div>
            <div><dt className="opacity-60">Expected {f.unitName} per version</dt><dd className="font-medium">{fmt(f.unitsPerVariant)}</dd></div>
            <div><dt className="opacity-60">Smallest difference it can spot</dt><dd className="font-medium">{f.mde >= 99 ? "–" : `${Math.round(f.mde * 100)}%`}</dd></div>
            <div><dt className="opacity-60">Needed for your target</dt><dd className="font-medium">{fmt(f.unitsNeededForTarget)} {f.unitName}</dd></div>
          </dl>
          {f.warnings.length > 0 && (
            <ul className="mt-4 space-y-1 text-sm">
              {f.warnings.map((w, i) => <li key={i}>{w.level === "stop" ? "⛔" : "⚠️"} {w.message}</li>)}
            </ul>
          )}
          <p className="mt-3 text-xs opacity-60">
            Estimate using {f.baselineSource === "brand" ? "your" : "a benchmark"} rate of {(f.baselineRate * 100).toFixed(2)}%, a standard 95% confidence / 80% power test.
            Real delivery varies, so treat this as a guide.
          </p>
        </section>
      )}

      {/* ---- Variants + rule ---- */}
      <section className="mt-8 grid gap-4 sm:grid-cols-2">
        {variants.map((x) => (
          <div key={x.key} className="rounded-xl border border-current/15 p-5 text-sm">
            <h3 className="font-semibold">{x.name}</h3>
            <ul className="mt-2 list-disc space-y-1 pl-5">{x.brief.map((b, i) => <li key={i}>{b}</li>)}</ul>
          </div>
        ))}
      </section>
      <section className="mt-6 rounded-xl border border-current/15 p-5 text-sm">
        <h2 className="text-lg font-semibold">How we&apos;ll pick a winner (decided now, before any results)</h2>
        <p className="mt-2">{e.decision_rule}</p>
      </section>

      {/* ---- Approval ---- */}
      <section className="mt-8 rounded-xl border border-current/15 p-5">
        <h2 className="text-lg font-semibold">Approval</h2>
        {draft ? (
          <ActionForm action={approveTestPlan.bind(null, orgId, testId)} className="mt-3 space-y-3 text-sm">
            <label className="flex items-start gap-2">
              <input type="checkbox" name="confirm" className="mt-1" />
              <span>I approve this test, with a budget of up to <span className="font-medium">{money(maxSpend)}</span> in total ({money(Number(e.daily_budget_per_variant_usd))} a day × 2 versions × {e.days} days), and I&apos;ll set it up in TikTok Ads Manager myself.</span>
            </label>
            {stops.length > 0 && (
              <label className="flex items-start gap-2">
                <input type="checkbox" name="accept_risks" className="mt-1" />
                <span>I&apos;ve read the ⛔ warnings above and want to run it anyway.</span>
              </label>
            )}
            <button className={buttonClass}>Approve and lock this plan</button>
            <p className="text-xs opacity-60">After approval the plan can&apos;t be changed, so results can&apos;t be judged by moved goalposts. Need changes later? Start a new plan.</p>
          </ActionForm>
        ) : approval ? (
          <p className="mt-2 text-sm">
            Approved {new Date(approval.created_at).toLocaleString("en-US", { timeZone: "America/New_York", dateStyle: "medium", timeStyle: "short" })} · budget up to {money(Number(approval.max_spend_usd))}
            {approval.accepted_risks ? " · warnings accepted" : ""}
            <span className="mt-1 block break-all text-xs opacity-50">Plan fingerprint: {approval.manifest_hash}</span>
          </p>
        ) : null}
      </section>

      {/* ---- Ads Manager setup ---- */}
      <section className="mt-8">
        <h2 className="text-lg font-semibold">Set it up in TikTok Ads Manager</h2>
        {draft && <p className="mt-1 text-sm text-amber-700">Approve the plan first. These steps may change while it&apos;s a draft.</p>}
        <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm">{steps.map((st, i) => <li key={i}>{st}</li>)}</ol>
      </section>
    </>
  );
}

export default function TestPlanPage(props: PageProps<"/app/[orgId]/tests/[testId]">) {
  return (
    <main className="mx-auto w-full max-w-4xl flex-1 px-6 py-16">
      <Suspense fallback={<p className="opacity-70">Loading test plan…</p>}>
        <TestPlan params={props.params} searchParams={props.searchParams} />
      </Suspense>
    </main>
  );
}
