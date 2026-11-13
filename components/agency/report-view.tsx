import type { ReportBody } from "@/lib/agency/report";
import { Figures } from "@/components/figures";

const usd = (v: number) => `$${Math.round(v).toLocaleString("en-US")}`;

/** The weekly client report, drawn the same way in the preview and on the shared link. */
export function ReportView({ brand, body }: { brand: string; body: ReportBody }) {
  return (
    <article>
      <p className="text-sm" style={{ color: "var(--muted)" }}>{brand} · week of {body.week.from} to {body.week.to}</p>
      <p className="mt-2 max-w-2xl text-xl font-semibold">{body.headline}</p>
      <Figures className="mt-6" items={body.figures} />
      <h2 className="mt-8 text-lg font-semibold">By channel</h2>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full min-w-[480px] text-sm tabular-nums">
          <thead className="opacity-60"><tr><th className="py-1 text-left font-medium">Channel</th><th className="font-medium">Spend</th><th className="font-medium">vs week before</th><th className="font-medium">Sales the platform claims</th><th className="font-medium">Return</th></tr></thead>
          <tbody>
            {body.channels.map((c) => (
              <tr key={c.channel} className="border-t border-current/10">
                <td className="py-2 text-left">{c.channel}</td><td>{usd(c.spend)}</td>
                <td>{c.change === null ? "new" : `${c.change >= 0 ? "+" : "−"}${Math.abs(Math.round(c.change * 100))}%`}</td>
                <td>{usd(c.revenue)}</td><td>{c.roas === null ? "–" : `${c.roas.toFixed(2)}×`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {body.plan && <p className="mt-4 text-sm">Month plan: {usd(body.plan.total)} · heading for {usd(body.plan.projected)} ({Math.round(body.plan.pace * 100)}%).</p>}
      <h2 className="mt-8 text-lg font-semibold">What we changed this week</h2>
      {body.changes.length ? <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">{body.changes.map((c, i) => <li key={i}>{c}</li>)}</ul> : <p className="mt-2 text-sm" style={{ color: "var(--muted)" }}>No changes were applied this week.</p>}
      {body.next.length > 0 && <><h2 className="mt-8 text-lg font-semibold">What&apos;s next</h2><ul className="mt-2 list-disc space-y-1 pl-5 text-sm">{body.next.map((c, i) => <li key={i}>{c}</li>)}</ul></>}
      <p className="mt-8 text-xs" style={{ color: "var(--muted)" }}>“Sales the platform claims” is each ad platform&apos;s own count, and platforms count the same order more than once. “All store sales per ad dollar” uses the store&apos;s total and is the fairer number.</p>
    </article>
  );
}
