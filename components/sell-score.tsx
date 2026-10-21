import { label } from "@/lib/content/tags";
import type { SellScore, ScorePart } from "@/lib/market/score";

const NAMES: Record<string, string> = { hook_type: "Hook", format: "Format", demo_style: "Demo", cta: "Call to action" };

/** Plain-English meaning of each confidence level, shown next to the score. */
const CONF_HELP = {
  high: "High confidence: based on 2+ styles, each seen in at least 20 videos.",
  medium: "Medium confidence: decent evidence, but some styles have only a handful of videos behind them.",
  low: "Low confidence: only a little evidence so far. Treat this as a hint, not a promise.",
  none: "",
} as const;

/** 1.4 → "40% more", 0.8 → "20% fewer", 1 → "about the same". */
export function scoreSentence(multiplier: number): string {
  const pct = Math.round((multiplier - 1) * 100);
  if (Math.abs(pct) < 3) return "about the same sales as";
  return pct > 0 ? `${pct}% more sales than` : `${Math.abs(pct)}% fewer sales than`;
}

const pct = (n: number) => `${n >= 0 ? "+" : ""}${Math.round(n * 100)}%`;

function sourceText(score: SellScore) {
  const brand = score.parts.some((p) => p.source === "brand");
  const market = score.parts.some((p) => p.source === "market");
  if (brand && market) return "your own TikTok Shop sales and public skincare sales estimates";
  return brand ? "your own TikTok Shop sales" : "public skincare sales estimates";
}

function FactorRow({ p }: { p: ScorePart }) {
  const up = p.used_lift >= 0;
  // Bar width: 50% lift fills the bar; capped so one big number doesn't dominate.
  const width = Math.min(100, Math.round((Math.abs(p.used_lift) / 0.5) * 100));
  return (
    <li className="grid grid-cols-[7rem_1fr_auto] items-center gap-2">
      <span className="truncate">
        <span className="opacity-60">{NAMES[p.dimension] ?? p.dimension}:</span>{" "}
        <span className="font-medium">{label(p.dimension as "hook_type", p.value)}</span>
      </span>
      <span className="h-1.5 rounded-full bg-current/10" aria-hidden="true">
        <span className={`block h-full rounded-full ${up ? "bg-emerald-600" : "bg-amber-600"}`} style={{ width: `${width}%` }} />
      </span>
      <span className="text-right tabular-nums">
        <span className="font-semibold">{pct(p.used_lift)}</span>
        <span className="block text-[11px] opacity-60">
          {p.videos} videos · {p.source === "brand" ? "your sales" : "skincare market"}
          {p.used_lift !== p.lift && ` · measured ${pct(p.lift!)}`}
        </span>
      </span>
    </li>
  );
}

/** "Will this sell?" badge: the headline in plain words, then why, then how sure we are. */
export function SellScoreBadge({ score }: { score: SellScore }) {
  if (score.multiplier === null) {
    return (
      <p className="mt-3 rounded-lg bg-current/5 px-3 py-2 text-xs opacity-80">
        <span className="font-semibold">Will this sell?</span> Not enough sales data on these styles to score it yet.
        Once more videos with this hook, format or demo have sold, a score will appear here.
      </p>
    );
  }
  const up = score.multiplier >= 1;
  const weighted = score.parts.some((p) => p.used_lift !== p.lift);
  return (
    <details className={`mt-3 rounded-lg px-3 py-2 text-sm ${up ? "bg-emerald-500/10" : "bg-amber-500/10"}`}>
      <summary className="cursor-pointer">
        <span className="font-semibold">Will this sell?</span>{" "}
        <span className="font-semibold">{score.multiplier}×</span>, expected {scoreSentence(score.multiplier)} {score.versus}{" "}
        per 1,000 views
        <span className="opacity-70"> · {score.confidence} confidence</span>
        <span className="ml-1 text-xs underline opacity-60">Why?</span>
      </summary>

      <p className="mt-2 text-xs font-semibold">What&apos;s driving it</p>
      <ul className="mt-1 space-y-1.5 text-xs">
        {score.parts.map((p) => (
          <FactorRow key={p.dimension} p={p} />
        ))}
      </ul>

      <p className="mt-3 text-xs font-semibold">How sure are we?</p>
      <p className="text-xs opacity-80">{CONF_HELP[score.confidence]}</p>

      <p className="mt-3 text-xs font-semibold">How it works</p>
      <p className="text-xs opacity-80">
        We look at this idea&apos;s style (hook, format, demo and call to action) and check how videos with the same styles
        actually sold, using {sourceText(score)}. Each style&apos;s effect is added up into one number. 1× means average;
        above 1× means it should sell more.
        {weighted && " Styles seen in only a few videos count for less, so one lucky video can't inflate the score."}
      </p>
      <p className="mt-2 text-xs opacity-60">
        It&apos;s a prediction from the style, not a guarantee. It can&apos;t yet spot when two styles work especially well
        together. Run an experiment to prove it.
      </p>
    </details>
  );
}

/** Small version for video cards: one line, reasons on click. Nothing when the video can't be scored. */
export function SellScoreChip({ score }: { score: SellScore }) {
  if (score.multiplier === null) return null;
  const up = score.multiplier >= 1;
  return (
    <details className="mt-1 text-xs">
      <summary
        className={`inline-flex cursor-pointer rounded-full px-2 py-0.5 font-medium ${up ? "bg-emerald-500/15 text-emerald-800" : "bg-amber-500/15 text-amber-800"}`}
        title={`Expected ${scoreSentence(score.multiplier)} ${score.versus} per 1,000 views`}
      >
        Likely to sell: {score.multiplier}× · {score.confidence}
      </summary>
      <p className="mt-1 opacity-80">
        Expected {scoreSentence(score.multiplier)} {score.versus} per 1,000 views, based on its style.
      </p>
      <ul className="mt-1 space-y-0.5 opacity-80">
        {score.parts.map((p) => (
          <li key={p.dimension}>
            {NAMES[p.dimension] ?? p.dimension} {label(p.dimension as "hook_type", p.value)}: {pct(p.used_lift)} ({p.videos} videos,{" "}
            {p.source === "brand" ? "your sales" : "skincare"})
          </li>
        ))}
        <li className="opacity-70">{CONF_HELP[score.confidence]}</li>
      </ul>
    </details>
  );
}
