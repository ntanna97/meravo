// One renderer for every skill's result: headline numbers, what to do, charts, tables and downloads.
import type { Block, Fmt, SkillResult } from "@/lib/skills/types";
import { fmt } from "@/lib/skills/util";
import { DownloadCsv } from "./download-csv";

const SERIES = ["var(--accent)", "#c27a93", "#8b7d83", "#b7791f"];
const SEV = {
  high: { label: "Fix first", bg: "var(--pill-negative-bg)", ink: "var(--pill-negative-ink)" },
  medium: { label: "Worth doing", bg: "var(--pill-warning-bg)", ink: "var(--pill-warning-ink)" },
  low: { label: "Opportunity", bg: "var(--pill-positive-bg)", ink: "var(--pill-positive-ink)" },
} as const;

function Card({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <section className="min-w-0 rounded-2xl border p-5 [overflow-wrap:anywhere]" style={{ borderColor: "var(--border)", background: "var(--surface)" }}>
      <h3 className="text-base font-semibold">{title}</h3>
      {note && <p className="mt-1 text-xs" style={{ color: "var(--muted)" }}>{note}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

function Bars({ b }: { b: Extract<Block, { kind: "bar" }> }) {
  const max = Math.max(1e-9, ...b.items.map((i) => Math.abs(i.value)));
  return (
    <ul className="grid gap-2.5">
      {b.items.map((i, k) => (
        <li key={k} className="grid grid-cols-[minmax(0,11rem)_1fr] items-center gap-3 text-sm max-sm:grid-cols-1 max-sm:gap-1">
          <div className="min-w-0">
            <p className="truncate font-medium" title={i.label}>{i.label}</p>
            {i.sub && <p className="truncate text-xs" style={{ color: "var(--muted)" }}>{i.sub}</p>}
          </div>
          <div className="flex items-center gap-2">
            <div className="h-3 flex-1 rounded-full" style={{ background: "var(--rule)" }}>
              <div className="h-3 rounded-full" style={{ width: `${Math.max(1.5, (Math.abs(i.value) / max) * 100)}%`, background: i.tone === "good" ? "var(--positive)" : i.tone === "bad" ? "var(--negative)" : "var(--accent)", opacity: i.tone === "muted" ? 0.55 : 1 }} />
            </div>
            <span className="w-20 shrink-0 text-right tabular-nums">{fmt(i.value, b.format)}</span>
          </div>
        </li>
      ))}
    </ul>
  );
}

function Line({ b }: { b: Extract<Block, { kind: "line" }> }) {
  const W = 640, H = 220, L = 56, R = 12, T = 12, B = 28;
  const all = b.series.flatMap((s) => s.values).filter((v): v is number => v !== null);
  if (all.length === 0) return <p className="text-sm opacity-60">No data.</p>;
  let lo = Math.min(...all), hi = Math.max(...all);
  if (hi === lo) { hi += 1; lo -= 1; }
  const pad = (hi - lo) * 0.08; lo = Math.max(lo > 0 ? 0 : lo - pad, lo - pad); hi += pad;
  const n = b.x.length;
  const x = (i: number) => L + (n <= 1 ? 0 : (i / (n - 1)) * (W - L - R));
  const y = (v: number) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
  const path = (vals: (number | null)[]) => vals.map((v, i) => (v === null ? null : `${x(i).toFixed(1)},${y(v).toFixed(1)}`)).filter(Boolean).join(" ");
  const ticks = [lo, (lo + hi) / 2, hi];
  const every = Math.max(1, Math.ceil(n / 8));
  return (
    <figure>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={b.title}>
        {ticks.map((t, i) => (
          <g key={i}>
            <line x1={L} x2={W - R} y1={y(t)} y2={y(t)} stroke="var(--border)" />
            <text x={L - 6} y={y(t) + 4} textAnchor="end" fontSize="11" fill="var(--muted)">{fmt(t, b.format)}</text>
          </g>
        ))}
        {b.x.map((lab, i) => ((i % every === 0 && !(i + every > n - 1 && b.x.slice(i + 1).some((l) => !/^\d+\/\d+$/.test(l)))) || !/^\d+\/\d+$/.test(lab)) && <text key={i} x={x(i)} y={H - 8} textAnchor={i === n - 1 ? "end" : i === 0 ? "start" : "middle"} fontSize="11" fill="var(--muted)">{lab}</text>)}
        {b.marks?.map((m, i) => m.index >= 0 && (
          <g key={i}>
            <line x1={x(m.index)} x2={x(m.index)} y1={T} y2={H - B} stroke="var(--negative)" strokeDasharray="4 3" />
            <text x={x(m.index) - 4} y={T + 10} textAnchor="end" fontSize="11" fill="var(--negative)">{m.label}</text>
          </g>
        ))}
        {b.series.map((s, k) => (
          <polyline key={s.name} points={path(s.values)} fill="none" stroke={SERIES[k % SERIES.length]} strokeWidth={k === 0 ? 2.25 : 1.5} strokeDasharray={/usual|average|baseline|break/i.test(s.name) ? "5 4" : undefined} strokeLinejoin="round" />
        ))}
      </svg>
      <figcaption className="mt-2 flex flex-wrap gap-4 text-xs" style={{ color: "var(--muted)" }}>
        {b.series.map((s, k) => (
          <span key={s.name} className="inline-flex items-center gap-1.5"><span className="inline-block h-0.5 w-4" style={{ background: SERIES[k % SERIES.length] }} />{s.name}</span>
        ))}
      </figcaption>
    </figure>
  );
}

function heat(v: number | null, lo: number, hi: number, scale: "high-good" | "high-bad" | "count") {
  if (v === null) return "var(--rule)";
  const t = hi === lo ? 0.5 : Math.max(0, Math.min(1, (v - lo) / (hi - lo)));
  if (scale === "count") return v === 0 ? "var(--surface)" : `color-mix(in srgb, var(--accent) ${Math.round(15 + t * 55)}%, var(--surface))`;
  const good = scale === "high-good" ? t : 1 - t;
  // red (bad) → pale → green (good)
  return good >= 0.5 ? `color-mix(in srgb, var(--positive) ${Math.round((good - 0.5) * 2 * 85)}%, var(--surface))` : `color-mix(in srgb, var(--negative) ${Math.round((0.5 - good) * 2 * 75)}%, var(--surface))`;
}
function Heat({ b }: { b: Extract<Block, { kind: "heatmap" }> }) {
  const vals = b.values.flat().filter((v): v is number => v !== null);
  const [lo, hi] = b.domain ?? [Math.min(...vals), Math.max(...vals)];
  const wide = b.cols.length > 12;
  return (
    <div className="overflow-x-auto">
      <table className="border-separate text-xs" style={{ borderSpacing: 2 }}>
        <thead>
          <tr>
            <th />
            {b.cols.map((c) => <th key={c} className="px-1 font-normal" style={{ color: "var(--muted)", maxWidth: wide ? 28 : 110 }}>{wide ? c : <span className="line-clamp-2">{c}</span>}</th>)}
          </tr>
        </thead>
        <tbody>
          {b.rows.map((r, i) => (
            <tr key={r}>
              <th className="pr-2 text-left font-normal whitespace-nowrap">{wide ? r.slice(0, 3) : r}</th>
              {b.values[i].map((v, j) => (
                <td key={j} title={`${r} · ${b.cols[j]}: ${fmt(v, b.format)}`} className="rounded text-center tabular-nums" style={{ background: heat(v, lo, hi, b.scale), minWidth: wide ? 24 : 72, height: wide ? 22 : 40 }}>
                  {wide ? "" : v === null ? "–" : fmt(v, b.format)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Table({ b }: { b: Extract<Block, { kind: "table" }> }) {
  if (b.rows.length === 0) return <p className="text-sm" style={{ color: "var(--muted)" }}>Nothing to show.</p>;
  const rows = b.limit ? b.rows.slice(0, b.limit) : b.rows;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b text-left" style={{ borderColor: "var(--border)", color: "var(--muted)" }}>
            {b.columns.map((c) => <th key={c.key} className={`py-2 pr-4 font-medium ${c.format && c.format !== "text" ? "text-right" : ""}`}>{c.label}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-b last:border-0" style={{ borderColor: "var(--rule)" }}>
              {b.columns.map((c) => {
                const v = r[c.key];
                const f: Fmt = c.format ?? "text";
                return <td key={c.key} className={`py-2 pr-4 align-top ${f !== "text" ? "text-right tabular-nums whitespace-nowrap" : ""}`}>{typeof v === "number" ? fmt(v, f) : v === null || v === undefined || v === "" ? "–" : String(v)}</td>;
              })}
            </tr>
          ))}
        </tbody>
      </table>
      {b.limit && b.rows.length > b.limit && <p className="mt-2 text-xs" style={{ color: "var(--muted)" }}>Showing {b.limit} of {b.rows.length}. Download for the full list.</p>}
    </div>
  );
}

export function SkillReport({ result }: { result: SkillResult }) {
  return (
    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-6">
      <p className="max-w-3xl text-lg leading-relaxed [overflow-wrap:anywhere]">{result.summary}</p>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {result.kpis.map((k) => (
          <div key={k.label} className="rounded-xl border p-4" style={{ borderColor: "var(--border)", background: "var(--surface)" }}>
            <p className="text-xs" style={{ color: "var(--muted)" }}>{k.label}</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums" style={{ color: k.tone === "good" ? "var(--positive)" : k.tone === "bad" ? "var(--negative)" : undefined }}>{k.value}</p>
            {k.hint && <p className="mt-1 text-xs" style={{ color: "var(--muted)" }}>{k.hint}</p>}
          </div>
        ))}
      </div>
      {result.findings.length > 0 && (
        <Card title="What to do">
          <ol className="grid gap-4">
            {result.findings.map((f, i) => (
              <li key={i} className="grid grid-cols-[auto_1fr] gap-3">
                <span className="mt-0.5 h-fit rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap" style={{ background: SEV[f.severity].bg, color: SEV[f.severity].ink }}>{SEV[f.severity].label}</span>
                <div>
                  <p className="font-medium">{f.title}{f.impact && <span className="ml-2 text-sm font-normal" style={{ color: "var(--muted)" }}>· {f.impact}</span>}</p>
                  <p className="mt-0.5 text-sm" style={{ color: "var(--muted)" }}>{f.detail}</p>
                </div>
              </li>
            ))}
          </ol>
        </Card>
      )}
      {result.blocks.map((b, i) => (
        <Card key={i} title={b.title} note={"note" in b ? b.note : undefined}>
          {b.kind === "bar" && <Bars b={b} />}
          {b.kind === "line" && <Line b={b} />}
          {b.kind === "heatmap" && <Heat b={b} />}
          {b.kind === "table" && <Table b={b} />}
          {b.kind === "text" && <div className="grid gap-2 text-sm" style={{ color: "var(--muted)" }}>{b.body.map((p, j) => <p key={j}>{p}</p>)}</div>}
        </Card>
      ))}
      {result.downloads && result.downloads.some((d) => d.rows.length) && (
        <Card title="Download">
          <div className="flex flex-wrap gap-3">
            {result.downloads.filter((d) => d.rows.length).map((d) => <DownloadCsv key={d.filename} name={d.name} filename={d.filename} rows={d.rows} />)}
          </div>
        </Card>
      )}
    </div>
  );
}
