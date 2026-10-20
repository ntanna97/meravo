import type { CreatorResult } from "@/lib/creators/economics";

const usd = (n: number | null) => (n === null ? "–" : new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(n));
export const ACTION_TONE: Record<CreatorResult["recommendation"]["action"], string> = {
  keep: "bg-emerald-700 text-white", renegotiate: "bg-amber-200 text-amber-950", new_direction: "bg-amber-100 text-amber-950",
  stop: "bg-red-700 text-white", wait: "bg-current/10", too_early: "bg-current/10",
};

/** The four questions from the PRD for one creator: activity, efficiency, commercial result, incrementality. */
export function ResultPanel({ r }: { r: CreatorResult }) {
  return (
    <div className="space-y-5 text-sm">
      <div className="rounded-xl border-2 border-[var(--accent)] p-4">
        <p className="flex flex-wrap items-center gap-2">
          <span className={`rounded-full px-3 py-0.5 text-xs font-semibold ${ACTION_TONE[r.recommendation.action]}`}>{r.recommendation.title}</span>
        </p>
        <p className="mt-2">{r.recommendation.why}</p>
      </div>
      <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-current/15 p-4">
          <dt className="font-semibold">1. Activity</dt>
          <dd className="mt-1 opacity-85">
            {[r.activity.contacted && "contacted", r.activity.replied && "replied", r.activity.accepted && "accepted", r.activity.posted && `posted (${r.activity.posts} video${r.activity.posts === 1 ? "" : "s"} with sales data)`].filter(Boolean).join(" → ") || "No activity yet"}
          </dd>
        </div>
        <div className="rounded-xl border border-current/15 p-4">
          <dt className="font-semibold">2. What it cost</dt>
          <dd className="mt-1 text-xl font-semibold">{usd(r.costs.total)}</dd>
          <dd className="mt-1 text-xs opacity-80">
            Samples {usd(r.costs.samples)} · fees {usd(r.costs.fees)} · paid boosts {usd(r.costs.amplification)} · commission {usd(r.costs.commission)}{r.costs.commissionEstimated ? " (estimated from the campaign %)" : ""}
          </dd>
        </div>
        <div className="rounded-xl border border-current/15 p-4">
          <dt className="font-semibold">3. What it brought in</dt>
          <dd className="mt-1 text-xl font-semibold">{usd(r.contribution.value)} <span className="text-sm font-normal opacity-80">after all costs</span></dd>
          <dd className="mt-1 text-xs opacity-80">
            Sales {usd(r.sales.gmv)} · {r.sales.orders} orders · {r.sales.per1k === null ? "–" : `$${r.sales.per1k.toFixed(2)}`} per 1,000 views{r.sales.vsTypical !== null ? ` (${r.sales.vsTypical}× your typical video)` : ""}
            {" "}· product cost {usd(r.contribution.productCost)} · shop fees {usd(r.contribution.shopFees)}
            {r.contribution.missingUnitCost ? " · some unit costs missing (Economics tab)" : ""}
          </dd>
        </div>
        <div className="rounded-xl border border-current/15 p-4">
          <dt className="font-semibold">4. Extra sales?</dt>
          <dd className="mt-1 opacity-85">
            {r.incrementality === "tested" ? "Backed by a test." : "Not tested. These are sales from their videos, which may include people who would have bought anyway. A holdout test is the only way to know."}
          </dd>
        </div>
      </dl>
    </div>
  );
}
