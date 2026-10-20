import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { BrandTabs } from "@/components/brand-tabs";
import { portfolio } from "@/lib/creators/economics";
import { loadResults } from "../results-data";
import { ACTION_TONE } from "../result-panel";

export const metadata = { title: "Creator results · Meravo" };
const usd = (n: number | null) => (n === null ? "–" : new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(n));

async function Results({ params }: { params: Promise<{ orgId: string }> }) {
  const { orgId } = await params;
  const supabase = await createClient();
  const [{ data: org }, data] = await Promise.all([
    supabase.from("organizations").select("name").eq("id", orgId).maybeSingle(),
    loadResults(supabase, orgId),
  ]);
  if (!org) notFound();
  const p = portfolio(data.rows.map((r) => r.result));
  const rows = [...data.rows].sort((a, b) => (b.result.contribution.value ?? -1e9) - (a.result.contribution.value ?? -1e9) || b.result.sales.gmv - a.result.sales.gmv);
  return (
    <>
      <BrandTabs orgId={orgId} orgName={org.name} active="creators" />
      <p className="mt-4 text-sm opacity-80"><Link href={`/app/${orgId}/creators`} className="underline">← Affiliate operations</Link></p>
      <h1 className="mt-3 text-3xl font-semibold tracking-tight">Creator results</h1>
      <p className="mt-2 max-w-3xl text-sm opacity-80">
        Every creator&apos;s costs (samples, fees, paid boosts, commission) against the sales their videos made, and what that left after product
        cost and shop fees. Sales come from your TikTok Shop video export; commission is estimated from the campaign % until you record what you paid.
        &ldquo;Extra sales&rdquo; (incrementality) is never assumed: only a holdout test can show it.
      </p>

      <div className="metric-grid mt-6">
        {[
          { label: "Profitable active creators", value: `${p.profitableActivated} of ${p.activated}`, hint: "Posted, and paid back after all costs (the north star)" },
          { label: "Cost per creator who posts", value: usd(p.costPerPublisher), hint: "All creator spend ÷ creators who posted" },
          { label: "Sales from creators", value: usd(p.totalGmv), hint: "From their videos in your export" },
          { label: "Left after all costs", value: usd(p.totalContribution), hint: p.totalContribution === null ? "Add unit costs to see this (Economics tab)" : `After ${usd(p.totalSpend)} creator spend, product cost and shop fees` },
        ].map((m) => (
          <div className="metric" key={m.label}><span className="metric-top">{m.label}</span><strong>{m.value}</strong><small>{m.hint}</small></div>
        ))}
      </div>

      {rows.length === 0 ? <p className="mt-6 text-sm opacity-80">No creator activity yet.</p> : (
        <div className="mt-8 overflow-x-auto rounded-xl border border-current/15">
          <table className="w-full min-w-[860px] text-left text-sm">
            <thead className="text-xs uppercase tracking-[0.1em] opacity-80">
              <tr><th className="px-4 py-2">Creator</th><th className="px-4 py-2">Next move</th><th className="px-4 py-2">Cost</th><th className="px-4 py-2">Sales</th><th className="px-4 py-2">Per 1k views</th><th className="px-4 py-2">Left after costs</th><th className="px-4 py-2">Return</th></tr>
            </thead>
            <tbody className="divide-y divide-current/10">
              {rows.map(({ creator_id, handle, result: r }) => (
                <tr key={creator_id}>
                  <td className="px-4 py-2"><Link className="font-medium underline" href={`/app/${orgId}/creators/people/${creator_id}?tab=performance`}>@{handle}</Link></td>
                  <td className="px-4 py-2"><span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${ACTION_TONE[r.recommendation.action]}`}>{r.recommendation.title}</span></td>
                  <td className="px-4 py-2 tabular-nums">{usd(r.costs.total)}{r.costs.commissionEstimated && r.costs.commission > 0 ? "*" : ""}</td>
                  <td className="px-4 py-2 tabular-nums">{usd(r.sales.gmv)}</td>
                  <td className="px-4 py-2 tabular-nums">{r.sales.per1k === null ? "–" : `$${r.sales.per1k.toFixed(2)}`}{r.sales.vsTypical !== null ? <span className="opacity-75"> ({r.sales.vsTypical}×)</span> : null}</td>
                  <td className={`px-4 py-2 font-semibold tabular-nums ${(r.contribution.value ?? 0) < 0 ? "text-red-800" : ""}`}>{usd(r.contribution.value)}</td>
                  <td className="px-4 py-2 tabular-nums">{r.contribution.roi === null ? "–" : `${r.contribution.roi.toFixed(1)}×`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="mt-2 text-xs opacity-75">* includes commission estimated from the campaign %. Typical video: {data.typicalPer1k === null ? "no sales export yet" : `$${data.typicalPer1k.toFixed(2)} per 1,000 views`}.</p>
    </>
  );
}

export default function ResultsPage(props: PageProps<"/app/[orgId]/creators/results">) {
  return (
    <main id="workspace-content" tabIndex={-1} className="workspace-page">
      <Suspense fallback={<p className="opacity-70">Loading results…</p>}>
        <Results params={props.params} />
      </Suspense>
    </main>
  );
}
