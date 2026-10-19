import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { label, PATTERN_DIMENSIONS, TAXONOMY } from "@/lib/content/tags";

type Row = { value: string; videos: number; expert_checked: number; median_er: number; median_views: number; lift_vs_library: number | null; best_video_id: string };

const MIN_SAMPLE = 5;

export async function WhatWorks({
  orgId,
  collectionId,
  dim,
  expertOnly,
  hrefFor,
  expertHref,
}: {
  orgId: string;
  collectionId: string | null;
  dim: keyof typeof PATTERN_DIMENSIONS;
  expertOnly: boolean;
  hrefFor: (dim: string) => string;
  expertHref: string;
}) {
  const supabase = await createClient();
  const { data } = await supabase.rpc("what_works", {
    p_org: orgId,
    p_dimension: dim,
    p_collection: collectionId,
    p_expert_only: expertOnly,
  });
  const rows = (data ?? []) as Row[];
  const maxEr = Math.max(...rows.map((r) => Number(r.median_er)), 0.0001);
  const total = rows.reduce((s, r) => s + r.videos, 0);
  const checked = rows.reduce((s, r) => s + r.expert_checked, 0);

  const nice = (v: string) => {
    if (dim === "has_discount") return v === "true" ? "Mentions a discount" : "No discount";
    return dim in TAXONOMY ? label(dim as keyof typeof TAXONOMY, v) : v;
  };

  return (
    <section className="mt-8 rounded-xl border border-current/15 p-5">
      <h2 className="text-lg font-semibold">What works</h2>
      <p className="mt-1 text-sm opacity-70">
        Typical engagement rate for each label, compared with your library&apos;s typical video. Expert-checked labels replace the AI&apos;s;
        the rest are AI guesses from text (captions, scripts, comments), not visuals yet.
      </p>
      <p className="mt-2 text-sm">
        <Link href={expertHref} className="underline">
          {expertOnly ? "Showing expert-checked videos only · show all" : "Show expert-checked videos only"}
        </Link>
      </p>
      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm">
        {Object.entries(PATTERN_DIMENSIONS).map(([k, v]) => (
          <Link key={k} href={hrefFor(k)} className={k === dim ? "font-semibold underline" : "opacity-70 hover:opacity-100"}>
            {v}
          </Link>
        ))}
      </div>

      {rows.length === 0 ? (
        <p className="mt-4 text-sm opacity-60">
          {expertOnly
            ? "No expert-checked videos yet. Use the Expert review tab to check some."
            : "No labelled videos yet. Labels appear a few minutes after a collection finishes."}
        </p>
      ) : (
        <ul className="mt-4 space-y-2 text-sm">
          {rows.map((r) => {
            const lift = r.lift_vs_library === null ? null : Number(r.lift_vs_library);
            const small = r.videos < MIN_SAMPLE;
            return (
              <li key={r.value} className="grid grid-cols-[minmax(0,10rem)_1fr_auto] items-center gap-3">
                <span className="truncate" title={nice(r.value)}>{nice(r.value)}</span>
                <span className="relative h-5 rounded bg-current/5">
                  <span
                    className={`absolute inset-y-0 left-0 rounded ${small ? "bg-current/20" : lift !== null && lift >= 0 ? "bg-emerald-500/60" : "bg-amber-500/50"}`}
                    style={{ width: `${Math.max(2, (Number(r.median_er) / maxEr) * 100)}%` }}
                  />
                </span>
                <span className="whitespace-nowrap text-right tabular-nums">
                  {(Number(r.median_er) * 100).toFixed(1)}%
                  {lift !== null && (
                    <span className={lift >= 0 ? "text-emerald-600" : "text-amber-600"}>
                      {" "}({lift >= 0 ? "+" : ""}{Math.round(lift * 100)}%)
                    </span>
                  )}
                  <span className="opacity-50"> · {r.videos} videos{r.expert_checked ? ` (${r.expert_checked} checked)` : ""}{small ? " · too few to trust" : ""} · </span>
                  <Link href={`/app/${orgId}/library/${r.best_video_id}`} className="underline opacity-70">best</Link>
                </span>
              </li>
            );
          })}
        </ul>
      )}
      <p className="mt-3 text-xs opacity-50">
        {total} labelled data points, {checked} checked by an expert. Patterns show what tends to go with high engagement, not proof that it causes it. Testing (coming next) is how we prove it.
      </p>
    </section>
  );
}
