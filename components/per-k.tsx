/**
 * Meravo's house number: sales per 1,000 views. Always drawn the same way, wherever it appears:
 * the figure on a butter highlight, then "per 1,000 views" in small type.
 * `value` is dollars (or units when `units` is set); null shows a dash.
 */
export function perKText(value: number | null | undefined, units = false) {
  if (value === null || value === undefined || !Number.isFinite(value)) return "–";
  const digits = value < 10 ? (units ? 1 : 2) : 0;
  const n = value.toLocaleString("en-US", { maximumFractionDigits: digits, minimumFractionDigits: units ? 0 : digits });
  return units ? n : `$${n}`;
}

export function PerK({
  value,
  units = false,
  size = "md",
  vs,
  className = "",
}: {
  value: number | null | undefined;
  /** Count units sold instead of dollars (the public skincare tracker). */
  units?: boolean;
  size?: "sm" | "md" | "lg";
  /** Optional comparison with the typical video, e.g. 1.6 → "1.6× typical". */
  vs?: number | null;
  className?: string;
}) {
  return (
    <span className={`per-k per-k-${size} ${className}`} title={units ? "Units sold per 1,000 views" : "Sales per 1,000 views"}>
      <b>{perKText(value, units)}</b>
      <span className="per-k-unit">{units ? "units " : ""}per 1,000 views</span>
      {vs !== null && vs !== undefined && Number.isFinite(vs) && (
        <span className={`per-k-vs ${vs >= 1 ? "is-up" : "is-down"}`}>{vs.toFixed(1)}× typical</span>
      )}
    </span>
  );
}
