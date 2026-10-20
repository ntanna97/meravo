// "What your best sellers do differently": compares teardowns of the brand's best-selling videos
// with its weaker ones, point by point. Pure code, unit-tested. Small samples are labelled as such.
import { THEMES, type Attr, type ThemeKey, type ThemeResult, fmtSec } from "./schema.ts";

export type VideoSales = { video_ref: string; tiktok_id: string | null; creator: string | null; caption: string | null; views: number; gmv_usd: number };
export type Cohort = "top" | "weak";

export const SELECT = { top: 15, weak: 5, minViews: 1000, refreshDays: 30, minSalesVideos: 5, competitorTop: 8 } as const;

/** Competitor runs: their best videos ("top") against the brand's own best ("weak" slot), so findings read
 *  "what their winners do that yours don't". */
export function competitorCohorts(theirs: string[], ours: string[]): Map<string, Cohort> {
  const m = new Map<string, Cohort>();
  for (const r of ours) m.set(r, "weak");
  for (const r of theirs) m.set(r, "top");
  return m;
}

/** What a run ranks videos by: real sales (TikTok Shop export) or, without one, public reach + engagement. */
export type Basis = "sales" | "engagement";

export type LibraryVideo = { external_id: string; author_handle: string | null; caption: string | null; views: number; engagements: number; engagement_rate: number | null };

/** Public mode: library videos expressed in the same shape, with total engagements standing in for sales,
 *  so "best" = most engagements and "weaker" = lowest engagement rate among videos with real reach. */
export function libraryAsVideos(rows: LibraryVideo[]): (VideoSales & { engagement_rate: number | null })[] {
  return rows
    .filter((r) => /^\d{15,22}$/.test(r.external_id))
    .map((r) => ({ video_ref: r.external_id, tiktok_id: r.external_id, creator: r.author_handle, caption: r.caption, views: r.views, gmv_usd: r.engagements, engagement_rate: r.engagement_rate }));
}

/** Sales if the brand has enough sold videos with TikTok ids, else engagement if the library has enough. */
export function chooseBasis(sales: VideoSales[], library: VideoSales[]): Basis | null {
  const usable = (xs: VideoSales[]) => xs.filter((v) => v.tiktok_id && v.views >= SELECT.minViews).length;
  if (usable(sales) >= SELECT.minSalesVideos) return "sales";
  if (usable(library) >= SELECT.minSalesVideos) return "engagement";
  return null;
}

const per1k = (v: VideoSales) => (v.views > 0 ? (v.gmv_usd / v.views) * 1000 : 0);

/** Splits the brand's videos into best sellers (highest sales) and weaker ones
 *  (lowest sales per 1,000 views among videos that still got real reach). */
export function cohorts(videos: VideoSales[], top: number = SELECT.top, weak: number = SELECT.weak): Map<string, Cohort> {
  const pool = videos.filter((v) => v.tiktok_id && v.views >= SELECT.minViews);
  const out = new Map<string, Cohort>();
  // With a small pool, keep about a third back as the weaker group so there's always something to compare.
  const weakN = Math.min(weak, Math.floor(pool.length / 3));
  const topN = Math.min(top, pool.length - weakN);
  const best = [...pool].filter((v) => v.gmv_usd > 0).sort((a, b) => b.gmv_usd - a.gmv_usd || b.views - a.views).slice(0, topN);
  for (const v of best) out.set(v.video_ref, "top");
  const views = pool.map((v) => v.views).sort((a, b) => a - b);
  const reach = views.length ? views[Math.floor(views.length / 4)] : 0; // ignore the lowest-reach quarter
  const others = pool.filter((v) => !out.has(v.video_ref));
  const reached = others.filter((v) => v.views >= reach);
  const rest = (reached.length >= weakN ? reached : others).sort((a, b) => per1k(a) - per1k(b) || b.views - a.views);
  for (const v of rest.slice(0, weakN)) out.set(v.video_ref, "weak");
  return out;
}

/** Which videos to break down now: the current cohorts, minus ones already broken down recently. */
export function pickVideos(videos: VideoSales[], recentlyDone: Set<string>, limit = SELECT.top + SELECT.weak, top: number = SELECT.top, weak: number = SELECT.weak) {
  const c = cohorts(videos, top, weak);
  return videos
    .filter((v) => c.has(v.video_ref) && !recentlyDone.has(v.video_ref))
    .sort((a, b) => (c.get(a.video_ref) === c.get(b.video_ref) ? b.gmv_usd - a.gmv_usd : c.get(a.video_ref) === "top" ? -1 : 1))
    .slice(0, limit)
    .map((v) => ({ ...v, cohort: c.get(v.video_ref)! }));
}

/** TikTok web address for a video id (the handle part is cosmetic; TikTok resolves the id). */
export function tiktokUrl(id: string, creator: string | null): string {
  if (!/^\d{15,22}$/.test(id)) throw new Error("Not a TikTok video id");
  const handle = creator && /^[A-Za-z0-9._]{1,40}$/.test(creator) ? creator : "tiktok";
  return `https://www.tiktok.com/@${handle}/video/${id}`;
}

// ---------------------------------------------------------------------------
export type TeardownForCompare = { video_ref: string; themes: Record<ThemeKey, ThemeResult> };
export type Finding = {
  theme: ThemeKey;
  point: string;
  label: string;
  top: string;
  weak: string;
  sentence: string;
  gap: number; // 0–1, bigger = more different
  n_top: number;
  n_weak: number;
  small_sample: boolean;
};

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const fmtNum = (a: Attr, n: number) =>
  a.kind === "seconds" ? fmtSec(n) : a.kind === "share" ? `${Math.round(n * 100)}%` : n >= 10 ? String(Math.round(n)) : n.toFixed(1);
const ofN = (k: number, n: number) => `${k} of ${n}`;

export const MIN_TOP = 3;
export const MIN_WEAK = 2;

export function compare(teardowns: TeardownForCompare[], cohortOf: Map<string, Cohort>): Finding[] {
  const top = teardowns.filter((t) => cohortOf.get(t.video_ref) === "top");
  const weak = teardowns.filter((t) => cohortOf.get(t.video_ref) === "weak");
  const out: Finding[] = [];
  for (const theme of THEMES) {
    for (const a of theme.attrs) {
      if (a.noCompare || a.kind === "text") continue;
      const vals = (group: TeardownForCompare[]) => group.map((t) => t.themes[theme.key]?.[a.key]).filter((v) => v !== null && v !== undefined);
      const vt = vals(top);
      const vw = vals(weak);
      if (vt.length < MIN_TOP || vw.length < MIN_WEAK) continue;
      const small = vt.length < 6 || vw.length < 4;
      const base = { theme: theme.key, point: a.key, label: a.label, n_top: vt.length, n_weak: vw.length, small_sample: small };

      if (a.kind === "seconds" || a.kind === "number" || a.kind === "share") {
        const mt = median(vt as number[]);
        const mw = median(vw as number[]);
        const gap = a.kind === "share" ? Math.abs(mt - mw) : Math.abs(mt - mw) / Math.max(Math.abs(mt), Math.abs(mw), a.kind === "seconds" ? 1 : 0.5);
        const verb = a.kind === "seconds" ? "at" : "";
        out.push({ ...base, top: fmtNum(a, mt), weak: fmtNum(a, mw), gap: Math.min(1, gap),
          sentence: `${a.label}: best sellers ${verb ? "at " : ""}${fmtNum(a, mt)} (typical), weaker videos ${verb ? "at " : ""}${fmtNum(a, mw)}.` });
      } else if (a.kind === "bool") {
        const kt = (vt as boolean[]).filter(Boolean).length;
        const kw = (vw as boolean[]).filter(Boolean).length;
        const gap = Math.abs(kt / vt.length - kw / vw.length);
        out.push({ ...base, top: ofN(kt, vt.length), weak: ofN(kw, vw.length), gap,
          sentence: `${a.label}: ${ofN(kt, vt.length)} best sellers, vs ${ofN(kw, vw.length)} weaker videos.` });
      } else {
        // enum / enums: the option whose share differs most between the groups.
        const has = (v: unknown, o: string) => (Array.isArray(v) ? v.includes(o) : v === o);
        let best: { o: string; kt: number; kw: number; gap: number } | null = null;
        for (const o of Object.keys(a.options ?? {})) {
          if (o === "other" || o === "none") continue;
          const kt = vt.filter((v) => has(v, o)).length;
          const kw = vw.filter((v) => has(v, o)).length;
          const gap = Math.abs(kt / vt.length - kw / vw.length);
          if (kt + kw > 0 && (!best || gap > best.gap)) best = { o, kt, kw, gap };
        }
        if (!best) continue;
        const name = a.options![best.o];
        out.push({ ...base, top: `${name}: ${ofN(best.kt, vt.length)}`, weak: `${name}: ${ofN(best.kw, vw.length)}`, gap: best.gap,
          sentence: `${a.label} "${name}": ${ofN(best.kt, vt.length)} best sellers, vs ${ofN(best.kw, vw.length)} weaker videos.` });
      }
    }
  }
  return out.sort((x, y) => y.gap - x.gap);
}

/** The strongest differences, at most a few per theme, for the page and the weekly briefs. */
export function headlineFindings(findings: Finding[], perTheme = 3, minGap = 0.25): Finding[] {
  const count = new Map<ThemeKey, number>();
  return findings.filter((f) => {
    if (f.gap < minGap) return false;
    const n = count.get(f.theme) ?? 0;
    if (n >= perTheme) return false;
    count.set(f.theme, n + 1);
    return true;
  });
}

/** Text block for the weekly-brief AI. */
export function findingsBlock(findings: Finding[], basis: Basis = "sales"): string {
  if (!findings.length) return "";
  if (basis === "engagement") {
    const lines = findings.map((f, i) => `${i + 1}. [${f.theme}] ${f.sentence.replaceAll("best sellers", "most-engaging videos")}${f.small_sample ? " (small sample)" : ""}`);
    return `<teardown_findings>\nFrom second-by-second teardowns of public TikTok videos about this brand, ranked by engagement (not sales; treat as weaker evidence than sales):\n${lines.join("\n")}\n</teardown_findings>`;
  }
  const lines = findings.map((f, i) => `${i + 1}. [${f.theme}] ${f.sentence}${f.small_sample ? " (small sample)" : ""}`);
  return `<teardown_findings>\nFrom second-by-second teardowns of this brand's best-selling videos vs its weaker ones:\n${lines.join("\n")}\n</teardown_findings>`;
}
