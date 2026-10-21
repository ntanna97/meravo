// Side-by-side compare of up to 4 breakdowns (Step 41). Pure code: unit-tested, used by the compare page.
import { formatValue, THEMES, type ThemeKey, type ThemeResult } from "./schema.ts";

export const MAX_COMPARE = 4;
export type Beat = { start: number; end: number; visual: string; spoken: string | null; on_screen_text: string | null; sound: string | null; key_frame?: boolean };

/** The three moments every brief talks about. The ending is the last 5 seconds (or the last third of a short video). */
export const MOMENTS = [
  { key: "hook", label: "Hook (first 3s)" },
  { key: "middle", label: "Middle" },
  { key: "ending", label: "Ending" },
] as const;
export type Moment = (typeof MOMENTS)[number]["key"];

export function momentOf(at: number, duration: number | null): Moment {
  const d = duration && duration > 0 ? duration : null;
  if (at < 3) return "hook";
  if (d && at >= Math.max(3, d - Math.min(5, d / 3))) return "ending";
  return "middle";
}

/** Beats split into hook / middle / ending by their start second. */
export function beatsByMoment(beats: Beat[], duration: number | null): Record<Moment, Beat[]> {
  const out: Record<Moment, Beat[]> = { hook: [], middle: [], ending: [] };
  for (const b of [...beats].sort((x, y) => x.start - y.start)) out[momentOf(b.start, duration)].push(b);
  return out;
}

/** Still frames split the same way. */
export function framesByMoment<T extends { at: number }>(frames: T[], duration: number | null): Record<Moment, T[]> {
  const out: Record<Moment, T[]> = { hook: [], middle: [], ending: [] };
  for (const f of [...frames].sort((x, y) => x.at - y.at)) out[momentOf(f.at, duration)].push(f);
  return out;
}

export type Row = { theme: ThemeKey; themeLabel: string; key: string; label: string; values: string[]; differs: boolean };

/** One row per point, one value per breakdown; `differs` marks rows where the picks don't agree. */
export function compareRows(themesList: Partial<Record<ThemeKey, ThemeResult>>[]): Row[] {
  const rows: Row[] = [];
  for (const theme of THEMES) {
    for (const a of theme.attrs) {
      const values = themesList.map((t) => formatValue(a, t?.[theme.key]?.[a.key]));
      if (values.every((v) => v === "Not seen")) continue;
      rows.push({ theme: theme.key, themeLabel: theme.label, key: a.key, label: a.label, values, differs: new Set(values).size > 1 });
    }
  }
  return rows;
}

/** Ids from the URL (?id=a&id=b or ?ids=a,b), valid UUIDs only, deduped, max 4. */
export function parseCompareIds(raw: string | string[] | undefined): string[] {
  const list = (Array.isArray(raw) ? raw : raw ? [raw] : []).flatMap((x) => x.split(","));
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  return Array.from(new Set(list.map((x) => x.trim().toLowerCase()).filter((x) => UUID.test(x)))).slice(0, MAX_COMPARE);
}

/** Parse the "Break down" form: "v:<uuid>" library videos and "a:<uuid>" kept ads, max 4 in total. */
export function parsePicks(values: string[]): { videos: string[]; ads: string[]; tooMany: boolean } {
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const seen = Array.from(new Set(values.map((v) => v.trim().toLowerCase())));
  const ok = seen.filter((v) => /^[va]:/.test(v) && UUID.test(v.slice(2)));
  return {
    videos: ok.filter((v) => v.startsWith("v:")).map((v) => v.slice(2)).slice(0, MAX_COMPARE),
    ads: ok.filter((v) => v.startsWith("a:")).map((v) => v.slice(2)).slice(0, MAX_COMPARE),
    tooMany: ok.length > MAX_COMPARE,
  };
}

/** "Best seller", "Your pick", "Top ad"… for a breakdown card. */
export function kindLabel(t: { cohort: string; competitor_id: string | null; ad_id?: string | null; engagement_rate: number | null; gmv_usd: number | string }) {
  if (t.ad_id) return "Top ad";
  if (t.competitor_id) return "Competitor";
  if (t.cohort === "picked") return "Your pick";
  const publicMode = t.engagement_rate !== null && Number(t.gmv_usd) === 0;
  return publicMode ? (t.cohort === "top" ? "Most engaging" : "Least engaging") : t.cohort === "top" ? "Best seller" : "Weaker video";
}
