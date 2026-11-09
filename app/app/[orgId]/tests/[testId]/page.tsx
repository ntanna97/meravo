import { Suspense } from "react";
import { Figures } from "@/components/figures";
import { Status, type Tone } from "@/components/status";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { ActionForm } from "@/components/action-form";
import { buttonClass, inputClass } from "@/lib/ui";
import { METRICS, STATUS_LABEL, type Feasibility, type MetricKey, type Variant } from "@/lib/experiments/plan";
import { approveTestPlan, recordOutcome, updateTestPlan } from "../actions";
import type { Readout } from "@/lib/experiments/analyze";
import { ResultsUpload } from "./results-upload";
import { AutoRefresh } from "../../products/import/[importId]/auto-refresh";

export const metadata = { title: "Test plan · Meravo" };

const STATUS_TONE: Record<string, Tone> = { draft: "neutral", approved: "good", running: "info", completed: "accent", cancelled: "neutral" };

const OUTCOME_VERDICT = {
  b_wins: { text: "B won", cls: "border-emerald-500/40 bg-emerald-500/10", tip: "The new idea beat your usual style, by the rule set before the test." },
  a_wins: { text: "A won", cls: "border-amber-500/40 bg-amber-500/10", tip: "Your usual style did better than the new idea. That's a real, useful answer." },
  inconclusive: { text: "Too close to call", cls: "border-current/20 bg-current/5", tip: "The difference could easily be luck, so nobody is declared the winner." },
  too_early: { text: "Still running", cls: "border-sky-500/40 bg-sky-500/10", tip: "The planned window isn't over yet. Numbers so far are shown, but no winner is called early." },
  not_enough_data: { text: "Not enough data yet", cls: "border-current/20 bg-current/5", tip: "There isn't enough in the upload to judge." },
} as const;
const NEXT = { scale: "Scale it up", iterate: "Try a new version of it", retest: "Test it again", stop: "Stop here" } as const;
const NEEDED: Record<string, string> = {
  ctr: "Clicks", hook_rate: "2-second video views", engagement_rate: "Engagements", add_to_cart_rate: "Adds to cart",
  conversion_rate: "Purchases", gmv_per_1k_views: "Gross revenue",
};
const pct = (n: number | null, d = 2) => (n === null ? "–" : `${(n * 100).toFixed(d)}%`);
const signed = (n: number | null) => (n === null ? "–" : `${n >= 0 ? "+" : ""}${Math.round(n * 100)}%`);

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
  const [{ data: e }, { data: approval }, { data: uploads }, { data: readouts }, { data: outcomes }] = await Promise.all([
    supabase.from("experiments").select("*, products(name), creative_hypotheses(title, hypothesis)").eq("id", testId).eq("org_id", orgId).maybeSingle(),
    supabase.from("experiment_approvals").select("approved_by, accepted_risks, max_spend_usd, manifest_hash, created_at").eq("experiment_id", testId).maybeSingle(),
    supabase.from("experiment_uploads").select("id, file_name, status, saved_rows, error, created_at").eq("experiment_id", testId).order("created_at", { ascending: false }).limit(20),
    supabase.from("experiment_readouts").select("id, upload_id, verdict, readout, created_at").eq("experiment_id", testId).order("created_at", { ascending: false }).limit(1),
    supabase.from("experiment_outcomes").select("id, readout_id, decision, note, created_at").eq("experiment_id", testId).order("seq", { ascending: false }).limit(20),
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
  const lastUpload = uploads?.[0] ?? null;
  const working = lastUpload?.status === "pending" || lastUpload?.status === "running";
  const latestReadout = readouts?.[0] ?? null;
  const r = (latestReadout?.readout ?? null) as Readout | null;
  const rv = latestReadout ? OUTCOME_VERDICT[latestReadout.verdict as keyof typeof OUTCOME_VERDICT] : null;

  return (
    <>
      <p className="text-sm opacity-60">
        <Link href={`/app/${orgId}/tests`} className="underline">Tests</Link> ·{" "}
        <Link href={`/app/${orgId}/products/${e.product_id}#idea-${e.hypothesis_id}`} className="underline">{e.products?.name}</Link>
      </p>
      <div className="mt-3 flex flex-wrap items-baseline gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">{e.code}: {e.creative_hypotheses?.title}</h1>
        <Status tone={STATUS_TONE[e.status] ?? "neutral"} className="text-xs font-medium">{s.text}</Status>
      </div>
      {(rv || v) && (
        <p className="page-summary">
          {rv && r ? <>Result: <strong>{rv.text}</strong> · B vs A {signed(r.relativeLift)} · {r.daysObserved} of {r.daysPlanned} days in</>
            : v ? <>Budget check: <strong>{v.text}</strong> · {money(maxSpend)} total over {e.days} days</> : null}
        </p>
      )}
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
          <Figures className="mt-4" items={[
            { label: "Total budget (both)", value: money(f.totalSpendUsd) },
            { label: `Expected ${f.unitName} per version`, value: fmt(f.unitsPerVariant) },
            { label: "Smallest difference it can spot", value: f.mde >= 99 ? "–" : `${Math.round(f.mde * 100)}%` },
            { label: "Needed for your target", value: `${fmt(f.unitsNeededForTarget)} ${f.unitName}` },
          ]} />
          {f.warnings.length > 0 && (
            <ul className="mt-4 space-y-1 text-sm">
              {f.warnings.map((w, i) => <li key={i}><span className="font-semibold">{w.level === "stop" ? "Stop:" : "Check:"}</span> {w.message}</li>)}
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
                <span>I&apos;ve read the stop warnings above and want to run it anyway.</span>
              </label>
            )}
            <button className={buttonClass}>Approve and lock this plan</button>
            <p className="text-xs opacity-60">After approval the plan can&apos;t be changed, so results can&apos;t be judged by moved goalposts. Need changes later? Start a new plan.</p>
          </ActionForm>
        ) : approval ? (
          <p className="mt-2 text-sm">
            Approved {new Date(approval.created_at).toLocaleString("en-US", { timeZone: "America/New_York", dateStyle: "medium", timeStyle: "short" })} · budget up to {money(Number(approval.max_spend_usd))}
            {approval.accepted_risks ? " · warnings accepted" : ""}
            <span className="mt-1 block break-all text-xs opacity-60">Plan fingerprint: {approval.manifest_hash}</span>
          </p>
        ) : null}
      </section>

      {/* ---- Results ---- */}
      {!draft && (
        <section id="result" className="mt-8 rounded-xl border border-current/15 p-5">
          <AutoRefresh active={working} />
          <h2 className="text-lg font-semibold">Results</h2>
          {sp.decided === "1" && <p className="mt-2 text-sm text-emerald-700">Saved. Your decision feeds into the next round of ideas for this product.</p>}
          {working && <p className="mt-2 text-sm opacity-70">The kitchen is saving your upload and working out the result… usually a few seconds.</p>}
          {lastUpload?.status === "failed" && <p className="mt-2 text-sm text-red-600">The last upload didn&apos;t save: {lastUpload.error}</p>}

          {r && rv && latestReadout && (
            <div className={`mt-4 rounded-xl border p-5 ${rv.cls}`}>
              <p className="text-xl font-semibold">{rv.text}</p>
              <p className="mt-1 text-sm">{rv.tip}</p>
              <div className="mt-4 overflow-x-auto">
                <table className="w-full min-w-[520px] text-sm">
                  <thead className="text-left opacity-60">
                    <tr><th className="py-1 pr-3 font-medium">Version</th><th className="py-1 pr-3 font-medium">Days</th><th className="py-1 pr-3 font-medium">Spend</th><th className="py-1 pr-3 font-medium">{r.metric === "gmv_per_1k_views" ? "Impressions" : r.unitName}</th><th className="py-1 pr-3 font-medium">{r.metric === "gmv_per_1k_views" ? "Sales per 1,000" : r.successName}</th><th className="py-1 font-medium">{metric?.label} (likely range)</th></tr>
                  </thead>
                  <tbody>
                    {(["a", "b"] as const).map((k) => {
                      const arm = r[k];
                      const money1k = r.metric === "gmv_per_1k_views";
                      return (
                        <tr key={k} className="border-t border-current/10">
                          <td className="py-1 pr-3 font-medium">{k.toUpperCase()}{k === "a" ? " (usual)" : " (new idea)"}</td>
                          <td className="py-1 pr-3">{arm.days}</td>
                          <td className="py-1 pr-3">{money(arm.spend)}</td>
                          <td className="py-1 pr-3">{fmt(arm.units)}</td>
                          <td className="py-1 pr-3">{money1k ? (arm.value === null ? "–" : money(arm.value)) : arm.successes === null ? "–" : fmt(arm.successes)}</td>
                          <td className="py-1">
                            {money1k
                              ? arm.value === null ? "–" : `${money(arm.value)} (${money(arm.low ?? 0)}–${money(arm.high ?? 0)})`
                              : `${pct(arm.value)} (${pct(arm.low)}–${pct(arm.high)})`}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <p className="mt-3 text-sm">
                B vs A: <span className="font-medium">{signed(r.relativeLift)}</span>
                {r.liftLow !== null && r.liftHigh !== null && <span className="opacity-70"> (likely between {signed(r.liftLow)} and {signed(r.liftHigh)})</span>}
                {r.pValue !== null && <span className="opacity-70"> · chance a gap this big is just luck: {r.pValue < 0.001 ? "under 0.1%" : `${(r.pValue * 100).toFixed(1)}%`} (needs under 5%)</span>}
              </p>
              <p className="mt-1 text-xs opacity-60">
                {r.daysObserved} of {r.daysPlanned} planned days · window {r.windowStart ?? "?"} to {r.windowEnd ?? "?"} · total spend {money(r.totalSpend)}
                {approval ? ` of ${money(Number(approval.max_spend_usd))} approved` : ""}
              </p>
              {r.warnings.length > 0 && (
                <ul className="mt-3 space-y-1 text-sm">{r.warnings.map((w, i) => <li key={i}><span className="font-semibold">{w.level === "stop" ? "Stop:" : "Check:"}</span> {w.message}</li>)}</ul>
              )}
            </div>
          )}

          {latestReadout && latestReadout.verdict !== "too_early" && (
            <ActionForm action={recordOutcome.bind(null, orgId, testId, latestReadout.id)} className="mt-5 space-y-3 text-sm">
              <p className="font-medium">What happens next?</p>
              <div className="flex flex-wrap gap-2">
                {Object.entries(NEXT).map(([k, v]) => (
                  <label key={k} className="flex items-center gap-2 rounded-lg border border-current/20 px-3 py-2">
                    <input type="radio" name="decision" value={k} required /> {v}
                  </label>
                ))}
              </div>
              <input name="note" maxLength={1000} className={inputClass} aria-label="Why? (optional, the AI reads this when suggesting new ideas)" placeholder="Why? (optional, the AI reads this when suggesting new ideas)" />
              <button className={buttonClass}>Save decision</button>
            </ActionForm>
          )}
          {(outcomes ?? []).length > 0 && (
            <ol className="mt-3 space-y-1 text-xs opacity-70">
              {(outcomes ?? []).map((o, i) => (
                <li key={o.id}>{NEXT[o.decision as keyof typeof NEXT]} · {new Date(o.created_at).toLocaleString("en-US", { timeZone: "America/New_York", dateStyle: "medium", timeStyle: "short" })}{i === 0 ? " · current" : ""}{o.note ? ` · “${o.note}”` : ""}</li>
              ))}
            </ol>
          )}

          <details className="mt-6" open={!latestReadout}>
            <summary className="cursor-pointer text-sm font-medium">{latestReadout ? "Upload a newer report" : "Upload the TikTok Ads report"}</summary>
            <ResultsUpload orgId={orgId} testId={testId} code={e.code} neededField={NEEDED[e.primary_metric] ?? null} />
          </details>
          {(uploads ?? []).length > 0 && (
            <ul className="mt-4 space-y-1 text-xs opacity-60">
              {(uploads ?? []).map((u) => (
                <li key={u.id}>{u.file_name} · {u.status}{u.status === "completed" ? ` · ${u.saved_rows} day-rows` : ""} · {new Date(u.created_at).toLocaleString("en-US", { timeZone: "America/New_York", dateStyle: "medium", timeStyle: "short" })}</li>
              ))}
            </ul>
          )}
          <p className="mt-3 text-xs opacity-60">Each upload is kept. The newest one is the one we read. The original files are stored privately.</p>
        </section>
      )}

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
    <main id="workspace-content" tabIndex={-1} className="workspace-page">
      <Suspense fallback={<p className="opacity-70">Loading test plan…</p>}>
        <TestPlan params={props.params} searchParams={props.searchParams} />
      </Suspense>
    </main>
  );
}
