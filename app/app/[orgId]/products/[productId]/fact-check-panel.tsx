import { ActionForm } from "@/components/action-form";
import { buttonClass } from "@/lib/ui";
import { FINDING_TYPES, type Finding } from "@/lib/ai/fact-check";
import { AutoRefresh } from "../import/[importId]/auto-refresh";
import { requestFactCheck } from "./fact-check-actions";

type Check = {
  id: string;
  status: string;
  summary: string | null;
  findings: Finding[];
  cost_usd: number | null;
  error: string | null;
  created_at: string;
};

const SEV: Record<string, string> = {
  high: "border-red-600/40 text-red-700",
  medium: "border-amber-600/40 text-amber-700",
  low: "border-current/20 opacity-80",
};

export function FactCheckPanel({ orgId, productId, check }: { orgId: string; productId: string; check: Check | null }) {
  const working = check?.status === "pending" || check?.status === "running";
  const order = { high: 0, medium: 1, low: 2 } as const;
  const findings = [...(check?.findings ?? [])].sort((a, b) => order[a.severity] - order[b.severity]);

  return (
    <section id="fact-check" className="mt-12">
      <AutoRefresh active={working} />
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 className="text-xl font-semibold">Fact-sheet check</h2>
        <ActionForm action={requestFactCheck.bind(null, orgId, productId)}>
          <button disabled={working} className={`${buttonClass} text-sm`}>
            {working ? "Checking…" : check ? "Check again" : "Run fact-sheet check"}
          </button>
        </ActionForm>
      </div>
      <p className="mt-1 text-sm opacity-70">
        Claude reads this product&apos;s facts, claims and your brand memory, and flags problems. It never changes your facts.
      </p>

      {check && (
        <div className="mt-4 rounded-xl border border-current/15 p-5">
          {working && <p className="opacity-70">Claude is reading your fact sheet… this takes about 10–30 seconds.</p>}
          {check.status === "failed" && <p className="text-red-600">The check didn&apos;t finish: {check.error}</p>}
          {check.status === "blocked" && <p className="text-amber-600">Paused: {check.error}</p>}
          {check.status === "completed" && (
            <>
              <p>{check.summary}</p>
              {findings.length === 0 ? (
                <p className="mt-3 text-emerald-600">No problems found.</p>
              ) : (
                <ul className="mt-4 space-y-3">
                  {findings.map((f, i) => (
                    <li key={i} className={`rounded-lg border p-3 text-sm ${SEV[f.severity]}`}>
                      <p className="font-medium">
                        {FINDING_TYPES[f.type]} · <span className="uppercase">{f.severity}</span>
                        <span className="font-normal opacity-60"> · {f.field.replace("_", " ")}{f.source === "rule" ? " · exact match" : ""}</span>
                      </p>
                      {f.claim_text && <p className="mt-1 italic opacity-80">&ldquo;{f.claim_text}&rdquo;</p>}
                      <p className="mt-1 text-foreground">{f.message}</p>
                      {f.suggestion && <p className="mt-1 text-foreground opacity-70">Suggestion: {f.suggestion}</p>}
                    </li>
                  ))}
                </ul>
              )}
              <p className="mt-4 text-xs opacity-50">
                Checked {new Date(check.created_at).toLocaleString("en-US", { timeZone: "America/New_York" })}
                {check.cost_usd !== null && ` · AI cost $${Number(check.cost_usd).toFixed(4)}`}
              </p>
            </>
          )}
        </div>
      )}
    </section>
  );
}
