import Link from "next/link";
import { BEATS, type LoopRow } from "@/lib/loop";
import { Status } from "./status";

/**
 * Today's opening: the weekly loop from the homepage (brief → creators → sales → test),
 * with each product placed where it is this week.
 */
export function WeeklyLoop({ rows, orgId }: { rows: LoopRow[]; orgId: string }) {
  return (
    <section className="weekly-loop" aria-labelledby="loop-heading">
      <h2 id="loop-heading" className="sr-only">This week&apos;s loop</h2>
      <ol className="loop-beats">
        {BEATS.map((b, i) => (
          <li key={b.key} className={`loop-beat loop-beat-${i + 1}`}>
            <span className="loop-day">{b.day},</span> {b.clause}
          </li>
        ))}
      </ol>
      {rows.length === 0 ? (
        <p className="loop-empty">
          No product is in the loop yet. <Link href={`/app/${orgId}/briefs`} className="underline">Write this week&apos;s briefs</Link> to start it.
        </p>
      ) : (
        <ul className="loop-rows">
          {rows.map((r) => (
            <li key={r.product_id} className="loop-row" style={{ ["--at" as string]: r.at }}>
              <Link href={`/app/${orgId}/products/${r.product_id}`} className="loop-product">{r.product || "A product"}</Link>
              {BEATS.map((b, i) => {
                const c = r.cells[b.key];
                return (
                  <span key={b.key} className={`loop-cell${i === r.at ? " is-now" : ""}${i < r.at ? " is-past" : ""}`} data-beat={b.day}>
                    {c ? (
                      c.href ? (
                        <Link href={c.href}><Status tone={c.tone}>{c.text}</Status></Link>
                      ) : (
                        <Status tone={c.tone}>{c.text}</Status>
                      )
                    ) : (
                      <span className="loop-blank" aria-label="Nothing yet">·</span>
                    )}
                  </span>
                );
              })}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
