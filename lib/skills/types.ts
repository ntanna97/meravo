// Shared shapes for Meravo skills. Every skill turns data feeds into one SkillResult,
// and one renderer draws every SkillResult, so all 49 skills look and behave the same.

export type Fmt = "usd" | "usd2" | "pct" | "num" | "x" | "dec" | "text";

export type Kpi = { label: string; value: string; hint?: string; tone?: "good" | "bad" };

export type Finding = {
  severity: "high" | "medium" | "low";
  title: string;
  detail: string;
  /** Plain-money effect, e.g. "$1,240 a month". */
  impact?: string;
};

export type BarItem = { label: string; value: number; sub?: string; tone?: "good" | "bad" | "muted" };

export type Block =
  | { kind: "bar"; title: string; note?: string; format: Fmt; items: BarItem[] }
  | {
      kind: "line";
      title: string;
      note?: string;
      format: Fmt;
      x: string[];
      series: { name: string; values: (number | null)[] }[];
      /** Shade a band (e.g. a forecast range) between two series, by name. */
      band?: { lower: string; upper: string };
      marks?: { index: number; label: string }[];
    }
  | {
      kind: "table";
      title: string;
      note?: string;
      columns: { key: string; label: string; format?: Fmt }[];
      rows: Record<string, string | number | null>[];
      /** Rows whose `tone` key is "bad"/"good" get tinted. */
      limit?: number;
    }
  | {
      kind: "heatmap";
      title: string;
      note?: string;
      format: Fmt;
      rows: string[];
      cols: string[];
      values: (number | null)[][];
      /** "high-good" = bigger is greener (e.g. ROAS); "high-bad" = bigger is redder (e.g. CPA, overlap). */
      scale: "high-good" | "high-bad" | "count";
      /** Fixed colour range (values outside are clamped); default = min..max of the data. */
      domain?: [number, number];
    }
  | { kind: "text"; title: string; body: string[] };

export type Download = { name: string; filename: string; rows: Record<string, string | number>[] };

export type SkillResult = {
  summary: string;
  kpis: Kpi[];
  findings: Finding[];
  blocks: Block[];
  downloads?: Download[];
};

export type Row = Record<string, string | number>;
