"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { cleanItems, guardItems, PLATFORMS, type Platform } from "@/lib/agency/changes";
import { createChangeSet } from "./actions";

type Row = { kind: "budget" | "status" | "negative"; campaign: string; from: string; to: string; status: "paused" | "enabled"; keyword: string; match: "exact" | "phrase" | "broad" };
const blank = (): Row => ({ kind: "budget", campaign: "", from: "", to: "", status: "paused", keyword: "", match: "exact" });

export function NewChangeForm({ orgId, maxDailyPct, budgets }: { orgId: string; maxDailyPct: number; budgets: Record<Platform, { campaign: string; budget: number }[]> }) {
  const router = useRouter();
  const [platform, setPlatform] = useState<Platform>("google");
  const [title, setTitle] = useState("");
  const [note, setNote] = useState("");
  const [rows, setRows] = useState<Row[]>([blank()]);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const input = "w-full rounded-lg border border-current/20 bg-transparent px-3 py-2 outline-none focus:border-current/60";
  const known = budgets[platform] ?? [];
  const set = (i: number, patch: Partial<Row>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const pickCampaign = (i: number, campaign: string) => {
    const b = known.find((k) => k.campaign === campaign);
    set(i, { campaign, ...(b && rows[i].kind === "budget" && !rows[i].from ? { from: String(b.budget) } : {}) });
  };
  const toItems = () => rows.filter((r) => r.campaign.trim()).map((r) => r.kind === "budget" ? { kind: "budget", campaign: r.campaign, from: Number(r.from), to: Number(r.to) } : r.kind === "status" ? { kind: "status", campaign: r.campaign, to: r.status } : { kind: "negative", campaign: r.campaign, keyword: r.keyword, match: r.match });
  const { items, errors } = cleanItems(toItems());
  const warnings = errors.length ? [] : guardItems(items, { platform, maxDailyPct });
  const submit = () => {
    if (!title.trim()) return setError("Give the change set a name.");
    if (errors.length) return setError(errors.slice(0, 3).join(" "));
    setError(null);
    start(async () => {
      const r = await createChangeSet(orgId, platform, title, note, toItems());
      if (r.error) return setError(r.error);
      router.push(`/app/${orgId}/changes/${r.id}`);
    });
  };
  return (
    <div className="mt-4 max-w-3xl">
      <div className="grid gap-3 sm:grid-cols-[12rem_1fr]">
        <label className="block text-sm font-medium">Platform
          <select className={`${input} mt-1`} value={platform} onChange={(e) => setPlatform(e.target.value as Platform)}>{PLATFORMS.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
        </label>
        <label className="block text-sm font-medium">Name
          <input className={`${input} mt-1`} maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Week 46 budget moves" />
        </label>
      </div>
      <datalist id="change-campaigns">{known.map((k) => <option key={k.campaign} value={k.campaign} />)}</datalist>
      <ul className="mt-4 space-y-3">
        {rows.map((r, i) => (
          <li key={i} className="grid gap-2 rounded-xl p-3 sm:grid-cols-[10rem_1fr_auto]" style={{ background: "var(--well)" }}>
            <select className={input} aria-label={`Kind of change ${i + 1}`} value={r.kind} onChange={(e) => set(i, { kind: e.target.value as Row["kind"] })}>
              <option value="budget">Daily budget</option><option value="status">Pause or resume</option>{platform === "google" && <option value="negative">Negative keyword</option>}
            </select>
            <div className="grid gap-2 sm:grid-cols-2">
              <input className={input} list="change-campaigns" aria-label={`Campaign ${i + 1}`} placeholder="Campaign name, exactly as in the ad account" value={r.campaign} onChange={(e) => pickCampaign(i, e.target.value)} />
              {r.kind === "budget" && <div className="flex items-center gap-2"><input className={input} inputMode="decimal" aria-label="Current daily budget" placeholder="Now $/day" value={r.from} onChange={(e) => set(i, { from: e.target.value })} /><span aria-hidden>→</span><input className={input} inputMode="decimal" aria-label="New daily budget" placeholder="New $/day" value={r.to} onChange={(e) => set(i, { to: e.target.value })} /></div>}
              {r.kind === "status" && <select className={input} aria-label="Pause or resume" value={r.status} onChange={(e) => set(i, { status: e.target.value as Row["status"] })}><option value="paused">Pause</option><option value="enabled">Resume</option></select>}
              {r.kind === "negative" && <div className="flex gap-2"><input className={input} aria-label="Keyword" placeholder="Keyword to block" maxLength={80} value={r.keyword} onChange={(e) => set(i, { keyword: e.target.value })} /><select className={`${input} max-w-28`} aria-label="Match type" value={r.match} onChange={(e) => set(i, { match: e.target.value as Row["match"] })}><option value="exact">Exact</option><option value="phrase">Phrase</option><option value="broad">Broad</option></select></div>}
            </div>
            <button type="button" className="px-2 text-sm underline" onClick={() => setRows(rows.length > 1 ? rows.filter((_, j) => j !== i) : [blank()])}>Remove</button>
          </li>
        ))}
      </ul>
      <button type="button" className="mt-2 text-sm underline" onClick={() => setRows([...rows, blank()])}>Add another change</button>
      <label className="mt-4 block text-sm font-medium">Why (optional)
        <input className={`${input} mt-1`} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} placeholder="The reason, for whoever approves it" />
      </label>
      {warnings.length > 0 && <ul className="mt-3 space-y-1 text-sm" style={{ color: "var(--urgent, #b42318)" }}>{warnings.map((w, i) => <li key={i}>{w.text} You can save it, but it can&apos;t be approved like this.</li>)}</ul>}
      {error && <p role="alert" className="mt-3 text-sm" style={{ color: "var(--urgent, #b42318)" }}>{error}</p>}
      <button type="button" className="primary-button mt-4" disabled={busy} onClick={submit}>{busy ? "Saving…" : "Propose these changes"}</button>
    </div>
  );
}
