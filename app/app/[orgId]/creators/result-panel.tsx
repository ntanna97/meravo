import type { CreatorResult } from "@/lib/creators/economics";
import { Figures } from "@/components/figures";
import { Status, type Tone } from "@/components/status";

const usd = (n: number | null) => (n === null ? "–" : new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(n));
export const ACTION_TONE: Record<CreatorResult["recommendation"]["action"], Tone> = {
  keep: "good", renegotiate: "warn", new_direction: "warn", stop: "urgent", wait: "neutral", too_early: "neutral",
};

/** The four questions from the PRD for one creator: activity, efficiency, commercial result, incrementality. */
export function ResultPanel({ r }: { r: CreatorResult }) {
  return (
    <div className="space-y-5 text-sm">
      <div className="rounded-xl border-2 border-[var(--accent)] p-4">
        <p className="flex flex-wrap items-center gap-2">
          <Status tone={ACTION_TONE[r.recommendation.action]} className="font-semibold">{r.recommendation.title}</Status>
        </p>
        <p className="mt-2">{r.recommendation.why}</p>
      </div>
      <Figures
        label="What this creator cost and brought in"
        items={[
          {
            label: "What it cost",
            value: usd(r.costs.total),
            hint: <>Samples {usd(r.costs.samples)} · fees {usd(r.costs.fees)} · paid boosts {usd(r.costs.amplification)} · commission {usd(r.costs.commission)}{r.costs.commissionEstimated ? " (estimated from the campaign %)" : ""}</>,
          },
          {
            label: "Left after all costs",
            value: usd(r.contribution.value),
            tone: r.contribution.value !== null && r.contribution.value < 0 ? "bad" : undefined,
            hint: (
              <>
                Sales {usd(r.sales.gmv)} · {r.sales.orders} orders · {r.sales.per1k === null ? "–" : `$${r.sales.per1k.toFixed(2)}`} per 1,000 views{r.sales.vsTypical !== null ? ` (${r.sales.vsTypical}× your typical video)` : ""}
                {" "}· product cost {usd(r.contribution.productCost)} · shop fees {usd(r.contribution.shopFees)}
                {r.contribution.missingUnitCost ? " · some unit costs missing (Economics tab)" : ""}
              </>
            ),
          },
        ]}
      />
      <dl className="grid gap-4 sm:grid-cols-2">
        <div>
          <dt className="font-semibold">Activity</dt>
          <dd className="mt-1 opacity-85">
            {[r.activity.contacted && "contacted", r.activity.replied && "replied", r.activity.accepted && "accepted", r.activity.posted && `posted (${r.activity.posts} video${r.activity.posts === 1 ? "" : "s"} with sales data)`].filter(Boolean).join(" → ") || "No activity yet"}
          </dd>
        </div>
        <div>
          <dt className="font-semibold">Extra sales?</dt>
          <dd className="mt-1 opacity-85">
            {r.incrementality === "tested" ? "Backed by a test." : "Not tested. These are sales from their videos, which may include people who would have bought anyway. A holdout test is the only way to know."}
          </dd>
        </div>
      </dl>
    </div>
  );
}
