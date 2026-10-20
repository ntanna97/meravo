import { THEMES } from "@/lib/teardown/schema";
import { headlineFindings, type Finding } from "@/lib/teardown/compare";

export function Findings({ findings, basis, names }: { findings: Finding[]; basis: "sales" | "engagement"; names?: [string, string] }) {
  const head = headlineFindings(findings);
  const [best, weak] = names ?? (basis === "sales" ? ["Best sellers", "Weaker"] : ["Most engaging", "Least engaging"]);
  if (!head.length) {
    return <p className="mt-3 text-sm opacity-70">Not enough difference yet between the strongest and weaker videos to call out. More teardowns make this sharper.</p>;
  }
  return (
    <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      {THEMES.map((t) => {
        const rows = head.filter((f) => f.theme === t.key);
        if (!rows.length) return null;
        return (
          <div key={t.key} className="rounded-xl border border-current/15 p-4">
            <h3 className="text-sm font-semibold uppercase tracking-[0.12em]">{t.label}</h3>
            <ul className="mt-3 space-y-3 text-sm">
              {rows.map((f) => (
                <li key={f.point}>
                  <p className="font-medium">{f.label}</p>
                  <p className="mt-0.5"><span className="text-emerald-800">{best}: {f.top}</span> <span className="opacity-60">·</span> <span className="opacity-75">{weak}: {f.weak}</span></p>
                  {f.small_sample && <p className="text-xs opacity-60">Small sample ({f.n_top} vs {f.n_weak} videos)</p>}
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </div>
  );
}
