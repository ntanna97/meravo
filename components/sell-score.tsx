import { label } from "@/lib/content/tags";
import type { SellScore } from "@/lib/market/score";

const CONF = { high: "high confidence", medium: "medium confidence", low: "low confidence", none: "" } as const;
const NAMES: Record<string, string> = { hook_type: "Hook", format: "Format", demo_style: "Demo", cta: "Call to action" };

/** "Will this sell?" badge with the reasons behind it (Step 47). */
export function SellScoreBadge({ score }: { score: SellScore }) {
  if (score.multiplier === null) {
    return (
      <p className="mt-3 rounded-lg bg-current/5 px-3 py-2 text-xs opacity-80">
        <span className="font-semibold">Will this sell?</span> Not enough sales data on these styles to score it yet.
      </p>
    );
  }
  const up = score.multiplier >= 1;
  return (
    <details className={`mt-3 rounded-lg px-3 py-2 text-sm ${up ? "bg-emerald-500/10" : "bg-amber-500/10"}`}>
      <summary className="cursor-pointer">
        <span className="font-semibold">Will this sell?</span> Predicted <span className="font-semibold">{score.multiplier}×</span> {score.versus}
        <span className="opacity-70"> · {CONF[score.confidence]}</span>
      </summary>
      <ul className="mt-2 space-y-1 text-xs">
        {score.parts.map((p) => (
          <li key={p.dimension}>
            {NAMES[p.dimension] ?? p.dimension}: <span className="font-medium">{label(p.dimension as "hook_type", p.value)}</span>{" "}
            {p.lift! >= 0 ? "+" : ""}{Math.round(p.lift! * 100)}% from {p.videos} videos {p.source === "brand" ? "of your sales" : "across skincare"}
            {p.used_lift !== p.lift && <span className="opacity-60"> (counted as {p.used_lift >= 0 ? "+" : ""}{Math.round(p.used_lift * 100)}%: fewer videos = less weight)</span>}
          </li>
        ))}
      </ul>
      <p className="mt-2 text-xs opacity-60">
        Plain maths from {score.parts.some((p) => p.source === "brand") ? "your TikTok Shop sales" : ""}{score.parts.some((p) => p.source === "brand") && score.parts.some((p) => p.source === "market") ? " and " : ""}{score.parts.some((p) => p.source === "market") ? "public skincare sales estimates" : ""}.
        It adds up each style&apos;s effect; it can&apos;t yet tell when two styles work especially well together. A test proves it.
      </p>
    </details>
  );
}
