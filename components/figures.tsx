import type { ReactNode } from "react";

export type Figure = { label: ReactNode; value: ReactNode; hint?: ReactNode; tone?: "good" | "bad" };

/**
 * Numbers set as type: one line of large figures, label underneath, no tiles.
 * Use this instead of a row of equal number boxes. The label comes first in the markup (screen readers),
 * the value is drawn first on screen (CSS order).
 */
export function Figures({ items, className = "", label }: { items: Figure[]; className?: string; label?: string }) {
  return (
    <dl className={`figures ${className}`} aria-label={label}>
      {items.map((f, i) => (
        <div key={i} className="figure" data-tone={f.tone}>
          <dt className="figure-label">{f.label}</dt>
          <dd className="figure-value">{f.value}</dd>
          {f.hint ? <dd className="figure-hint">{f.hint}</dd> : null}
        </div>
      ))}
    </dl>
  );
}
