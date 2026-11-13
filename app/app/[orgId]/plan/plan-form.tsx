"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { checkPlan, splitByWeights, type PlanChannel } from "@/lib/agency/plan";
import { savePlan } from "./actions";

type Start = { month: string; total: number; channels: PlanChannel[]; targetRoas: number | null; targetCpa: number | null; targetMer: number | null };

export function PlanForm({ orgId, start, recent, known }: { orgId: string; start: Start; recent: { channel: string; weight: number }[]; known: string[] }) {
  const router = useRouter();
  const [total, setTotal] = useState(start.total ? String(start.total) : "");
  const [rows, setRows] = useState<{ channel: string; budget: string }[]>(start.channels.length ? start.channels.map((c) => ({ channel: c.channel, budget: String(c.budget) })) : [{ channel: "", budget: "" }]);
  const [targets, setTargets] = useState({ roas: start.targetRoas ? String(start.targetRoas) : "", cpa: start.targetCpa ? String(start.targetCpa) : "", mer: start.targetMer ? String(start.targetMer) : "" });
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, start_] = useTransition();
  const input = "w-full rounded-lg border border-current/20 bg-transparent px-3 py-2 outline-none focus:border-current/60";
  const sum = rows.reduce((a, r) => a + (Number(r.budget) || 0), 0);
  const plan = () => ({
    month: start.month, total: Number(total) || 0, channels: rows.filter((r) => r.channel.trim() || r.budget).map((r) => ({ channel: r.channel.trim(), budget: Number(r.budget) || 0 })),
    targetRoas: Number(targets.roas) || null, targetCpa: Number(targets.cpa) || null, targetMer: Number(targets.mer) || null,
  });
  const set = (i: number, k: "channel" | "budget", v: string) => { setSaved(false); setRows(rows.map((r, j) => (j === i ? { ...r, [k]: v } : r))); };
  const useRecent = () => {
    const t = Number(total) || 0;
    if (!t || !recent.length) return setError(recent.length ? "Type the month's total first." : "There's no spend by channel yet to copy the split from.");
    setError(null); setSaved(false);
    setRows(splitByWeights(t, recent).map((c) => ({ channel: c.channel, budget: String(c.budget) })));
  };
  const submit = () => {
    const p = plan();
    const problems = checkPlan(p);
    if (problems.length) return setError(problems.join(" "));
    setError(null);
    start_(async () => {
      const r = await savePlan(orgId, p, note);
      if (r.error) return setError(r.error);
      setSaved(true); setNote(""); router.refresh();
    });
  };
  return (
    <div className="mt-4 max-w-2xl">
      <label className="block text-sm font-medium">Total budget for the month ($)
        <input className={`${input} mt-1`} inputMode="decimal" value={total} onChange={(e) => { setSaved(false); setTotal(e.target.value); }} placeholder="30000" />
      </label>
      <div className="mt-5 flex items-baseline justify-between gap-3">
        <p className="text-sm font-medium">Budget by channel</p>
        <button type="button" onClick={useRecent} className="text-sm underline">Split it like the last 30 days</button>
      </div>
      <datalist id="plan-channels">{known.map((k) => <option key={k} value={k} />)}</datalist>
      <ul className="mt-2 space-y-2">
        {rows.map((r, i) => (
          <li key={i} className="flex gap-2">
            <input className={input} list="plan-channels" aria-label={`Channel ${i + 1}`} placeholder="Channel, e.g. Meta" value={r.channel} onChange={(e) => set(i, "channel", e.target.value)} />
            <input className={`${input} max-w-36 text-right`} inputMode="decimal" aria-label={`Budget for channel ${i + 1}`} placeholder="0" value={r.budget} onChange={(e) => set(i, "budget", e.target.value)} />
            <button type="button" className="px-2 text-sm underline" onClick={() => { setSaved(false); setRows(rows.length > 1 ? rows.filter((_, j) => j !== i) : [{ channel: "", budget: "" }]); }} aria-label={`Remove channel ${i + 1}`}>Remove</button>
          </li>
        ))}
      </ul>
      <div className="mt-2 flex items-baseline justify-between text-sm">
        <button type="button" className="underline" onClick={() => rows.length < 12 && setRows([...rows, { channel: "", budget: "" }])}>Add a channel</button>
        <p style={{ color: Math.abs(sum - (Number(total) || 0)) > 1 ? "var(--urgent, #b42318)" : "var(--muted)" }}>
          Channels add up to ${Math.round(sum).toLocaleString("en-US")}{Number(total) ? ` of $${Math.round(Number(total)).toLocaleString("en-US")}` : ""}
        </p>
      </div>
      <div className="mt-5 grid gap-3 sm:grid-cols-3">
        <label className="block text-sm font-medium">ROAS target<input className={`${input} mt-1`} inputMode="decimal" placeholder="e.g. 3" value={targets.roas} onChange={(e) => setTargets({ ...targets, roas: e.target.value })} /></label>
        <label className="block text-sm font-medium">CPA target ($)<input className={`${input} mt-1`} inputMode="decimal" placeholder="optional" value={targets.cpa} onChange={(e) => setTargets({ ...targets, cpa: e.target.value })} /></label>
        <label className="block text-sm font-medium">MER target<input className={`${input} mt-1`} inputMode="decimal" placeholder="e.g. 5" value={targets.mer} onChange={(e) => setTargets({ ...targets, mer: e.target.value })} /></label>
      </div>
      <p className="mt-1 text-xs" style={{ color: "var(--muted)" }}>ROAS = sales an ad platform claims per ad dollar. MER = all store sales per ad dollar. Leave any target empty.</p>
      <label className="mt-4 block text-sm font-medium">What changed (optional)
        <input className={`${input} mt-1`} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Moved $3,000 from Meta to Google for Black Friday" />
      </label>
      {error && <p role="alert" className="mt-3 text-sm" style={{ color: "var(--urgent, #b42318)" }}>{error}</p>}
      {saved && <p role="status" className="mt-3 text-sm">Saved as a new version. An owner approves it below.</p>}
      <button type="button" className="primary-button mt-4" disabled={busy} onClick={submit}>{busy ? "Saving…" : "Save as a new version"}</button>
    </div>
  );
}
