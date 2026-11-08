// Pure part of Today's skill items (unit-tested).
import type { SkillResult } from "./types.ts";

/** Skills worth a line on Today: money at stake now, or something breaking. */
export const HEADLINE_SKILLS = ["wasted-spend-finder", "anomaly-detection", "pacing-monitor", "creative-fatigue-detection", "channel-mix-optimizer", "cpa-diagnostics"];

/** "$1,240 a month" → 1240 (for ordering). */
export const dollars = (s?: string) => {
  const m = (s ?? "").match(/\$([\d,]+(?:\.\d+)?)/);
  return m ? Number(m[1].replace(/,/g, "")) : 0;
};

/** One finding per skill (its most severe, then biggest), high and medium only, at most three overall. */
export function pickHeadlines(runs: { slug: string; skill: string; result: SkillResult }[]) {
  const rank = { high: 0, medium: 1, low: 2 } as const;
  return runs.flatMap((r) => {
    const f = [...r.result.findings].filter((x) => x.severity !== "low").sort((a, b) => rank[a.severity] - rank[b.severity] || dollars(b.impact) - dollars(a.impact))[0];
    return f ? [{ slug: r.slug, skill: r.skill, title: f.title, impact: f.impact, severity: f.severity, value: dollars(f.impact) }] : [];
  }).sort((a, b) => rank[a.severity] - rank[b.severity] || b.value - a.value).slice(0, 3);
}
