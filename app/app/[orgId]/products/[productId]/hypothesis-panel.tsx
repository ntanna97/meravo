import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { ActionForm } from "@/components/action-form";
import { buttonClass, inputClass } from "@/lib/ui";
import { label, TAXONOMY } from "@/lib/content/tags";
import { PRIMARY_METRICS, type GuardFinding, type PatternIn } from "@/lib/content/hypotheses";
import { AutoRefresh } from "../import/[importId]/auto-refresh";
import { decideHypothesis, requestHypotheses } from "./hypothesis-actions";
import { createTestPlan } from "../../tests/actions";
import { requestShortlist } from "../../creators/actions";
import { SellScoreBadge } from "@/components/sell-score";
import { sellScore, type Evidence } from "@/lib/market/score";
import { isSkincare } from "@/lib/market/patterns";
import { scoreEvidence } from "@/lib/market/client-data";
import { PredictionCheckLine } from "@/components/prediction-check";
import { predictionCheck, type PredictionCheck } from "@/lib/market/prediction";
import { predictionInputs } from "@/lib/market/prediction-data";

type Run = { id: string; status: string; summary: string | null; cost_usd: number | null; error: string | null; created_at: string };
type Idea = {
  id: string; hypothesis_run_id: string; rank: number; title: string; hypothesis: string;
  hook_type: string | null; format: string | null; demo_style: string | null; cta: string | null;
  sell_multiplier?: number | string | null;
  control: string | null; primary_metric: keyof typeof PRIMARY_METRICS; example_hook_line: string | null;
  creative_outline: string | null; rationale: string | null; confidence: number | null; uncertainty: string | null;
  risks: string[]; claim_ids: string[]; evidence_patterns: PatternIn[]; evidence_video_ids: string[];
  guard_status: "ok" | "flagged" | "blocked"; guard_findings: GuardFinding[]; created_at: string;
};
type Decision = {
  id: string; hypothesis_id: string; decision: "approve" | "reject"; edited_title: string | null;
  edited_hypothesis: string | null; note: string | null; created_at: string;
};

const GUARD = {
  ok: { text: "Passed safety check", cls: "bg-emerald-500/15 text-emerald-700" },
  flagged: { text: "Check before using", cls: "bg-amber-500/15 text-amber-700" },
  blocked: { text: "Blocked by safety check", cls: "bg-red-500/15 text-red-700" },
} as const;

const when = (s: string) => new Date(s).toLocaleString("en-US", { timeZone: "America/New_York", dateStyle: "medium", timeStyle: "short" });

type TestRef = { id: string; code: string; status: string };

function IdeaCard({
  orgId, productId, idea, history, claims, videos, tests, evidence, position, check,
}: {
  position?: number; check?: PredictionCheck;
  orgId: string; productId: string; idea: Idea; history: Decision[]; evidence: { brand: Evidence[]; market: Evidence[] };
  claims: Map<string, { claim_text: string; status: string }>; videos: Map<string, string | null>; tests: TestRef[];
}) {
  const latest = history[0];
  const title = latest?.edited_title ?? idea.title;
  const statement = latest?.edited_hypothesis ?? idea.hypothesis;
  const g = GUARD[idea.guard_status];
  return (
    <li id={`idea-${idea.id}`} className="rounded-xl border border-current/15 p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-base font-semibold">#{position ?? idea.rank} {title}</h3>
        <span className="flex flex-wrap gap-2 text-xs font-medium">
          <span className={`rounded-full px-2 py-0.5 ${g.cls}`}>{g.text}</span>
          {latest && (
            <span className={`rounded-full px-2 py-0.5 ${latest.decision === "approve" ? "bg-emerald-600 text-white" : "bg-current/10"}`}>
              {latest.decision === "approve" ? "Approved" : "Rejected"}
            </span>
          )}
        </span>
      </div>
      <p className="mt-2">{statement}</p>
      <SellScoreBadge score={sellScore(idea, evidence.brand, evidence.market)} />

      {latest?.decision === "approve" && check && <PredictionCheckLine check={check} />}
      {latest?.decision === "approve" && idea.guard_status !== "blocked" && (
        <div className="mt-3 flex flex-wrap items-center gap-3 rounded-lg bg-emerald-500/10 px-3 py-2 text-sm">
          <ActionForm action={createTestPlan.bind(null, orgId, productId, idea.id)}>
            <button className={`${buttonClass} text-sm`}>{tests.length ? "Plan another test" : "Plan a test"}</button>
          </ActionForm>
          <ActionForm action={requestShortlist.bind(null, orgId, productId, idea.id)}>
            <button className="rounded-lg border border-current/30 px-4 py-2 text-sm font-medium">Find creators</button>
          </ActionForm>
          {tests.map((t) => (
            <Link key={t.id} href={`/app/${orgId}/tests/${t.id}`} className="underline">{t.code} ({t.status})</Link>
          ))}
        </div>
      )}

      <dl className="mt-3 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
        <div className="flex justify-between gap-3"><dt className="opacity-60">Measure</dt><dd className="text-right font-medium">{PRIMARY_METRICS[idea.primary_metric]}</dd></div>
        <div className="flex justify-between gap-3"><dt className="opacity-60">Compared with</dt><dd className="text-right">{idea.control ?? "–"}</dd></div>
        <div className="flex justify-between gap-3"><dt className="opacity-60">Hook</dt><dd className="text-right">{label("hook_type", idea.hook_type)}</dd></div>
        <div className="flex justify-between gap-3"><dt className="opacity-60">Format</dt><dd className="text-right">{label("format", idea.format)}</dd></div>
        <div className="flex justify-between gap-3"><dt className="opacity-60">Demo</dt><dd className="text-right">{label("demo_style", idea.demo_style)}</dd></div>
        <div className="flex justify-between gap-3"><dt className="opacity-60">Call to action</dt><dd className="text-right">{label("cta", idea.cta)}</dd></div>
      </dl>

      {idea.example_hook_line && <p className="mt-3 text-sm"><span className="opacity-60">Example opening:</span> &ldquo;{idea.example_hook_line}&rdquo;</p>}
      {idea.creative_outline && <p className="mt-1 whitespace-pre-line text-sm"><span className="opacity-60">Outline:</span> {idea.creative_outline}</p>}

      <details className="mt-3 text-sm">
        <summary className="cursor-pointer font-medium">Evidence, confidence and risks</summary>
        {idea.rationale && <p className="mt-2">{idea.rationale}</p>}
        {idea.evidence_patterns.length > 0 && (
          <ul className="mt-2 flex flex-wrap gap-2 text-xs">
            {idea.evidence_patterns.map((p, i) => (
              <li key={i} className="rounded-full border border-current/20 px-2 py-1">
                {(TAXONOMY as Record<string, Record<string, string>>)[p.dimension]?.[p.value] ?? p.value}
                {p.lift_vs_library !== null && ` ${p.lift_vs_library >= 0 ? "+" : ""}${Math.round(p.lift_vs_library * 100)}%`}
                {` · ${p.videos} videos${p.expert_checked ? `, ${p.expert_checked} checked` : ""}`}
                {p.videos < 5 && " · weak"}
              </li>
            ))}
          </ul>
        )}
        {idea.evidence_video_ids.length > 0 && (
          <ul className="mt-2 list-disc pl-5">
            {idea.evidence_video_ids.map((v) => (
              <li key={v}><Link href={`/app/${orgId}/library/${v}`} className="underline">{videos.get(v)?.slice(0, 90) || "Example video"}</Link></li>
            ))}
          </ul>
        )}
        {idea.claim_ids.length > 0 && (
          <p className="mt-2">
            <span className="opacity-60">Uses your claims:</span>{" "}
            {idea.claim_ids.map((c) => {
              const cl = claims.get(c);
              return cl ? `“${cl.claim_text}” (${cl.status})` : "a claim that was since removed";
            }).join("; ")}
          </p>
        )}
        <p className="mt-2">
          <span className="opacity-60">AI confidence:</span> {idea.confidence === null ? "–" : `${Math.round(Number(idea.confidence) * 100)}%`}
          {idea.uncertainty && <span className="opacity-70"> · {idea.uncertainty}</span>}
        </p>
        {idea.risks.length > 0 && <p className="mt-1"><span className="opacity-60">Risks:</span> {idea.risks.join("; ")}</p>}
        <p className="mt-2 text-xs opacity-60">Patterns show what tends to go with high engagement, not proof it causes it. A test proves it.</p>
      </details>

      {idea.guard_findings.length > 0 && (
        <ul className="mt-3 space-y-1 text-sm">
          {idea.guard_findings.map((f, i) => (
            <li key={i} className={f.level === "block" ? "text-red-700" : "text-amber-700"}><span className="font-semibold">{f.level === "block" ? "Blocked:" : "Check:"}</span> {f.message}</li>
          ))}
        </ul>
      )}

      <details className="mt-4" open={!latest && idea.guard_status !== "blocked"}>
        <summary className="cursor-pointer text-sm font-medium">{latest ? "Change decision" : "Decide"}</summary>
        <ActionForm action={decideHypothesis.bind(null, orgId, productId, idea.id)} className="mt-3 space-y-3 text-sm">
          {idea.guard_status !== "blocked" && (
            <>
              <label className="flex flex-col gap-1">
                <span className="opacity-70">Title (edit if you like)</span>
                <input name="edited_title" defaultValue={title} maxLength={200} className={inputClass} />
              </label>
              <label className="flex flex-col gap-1">
                <span className="opacity-70">Hypothesis (edit if you like)</span>
                <textarea name="edited_hypothesis" defaultValue={statement} maxLength={1000} rows={3} className={inputClass} />
              </label>
            </>
          )}
          <label className="flex flex-col gap-1">
            <span className="opacity-70">Note (optional, the AI reads this next time)</span>
            <input name="note" maxLength={1000} className={inputClass} placeholder="e.g. We never do GRWM, too slow for our audience." />
          </label>
          <div className="flex flex-wrap gap-3">
            {idea.guard_status !== "blocked" && <button name="decision" value="approve" className={buttonClass}>Approve</button>}
            <button name="decision" value="reject" className="rounded-lg border border-current/30 px-4 py-2.5 font-medium">Reject</button>
          </div>
        </ActionForm>
      </details>

      {history.length > 0 && (
        <ol className="mt-3 space-y-1 text-xs opacity-70">
          {history.map((d, i) => (
            <li key={d.id}>
              {d.decision === "approve" ? "Approved" : "Rejected"}{d.edited_title || d.edited_hypothesis ? " with edits" : ""} · {when(d.created_at)}
              {i === 0 ? " · current" : ""}{d.note ? ` · “${d.note}”` : ""}
            </li>
          ))}
        </ol>
      )}
    </li>
  );
}

export async function HypothesisPanel({ orgId, productId }: { orgId: string; productId: string }) {
  const supabase = await createClient();
  const [{ data: runs }, { data: ideasRaw }, { data: claimRows }, { data: product }] = await Promise.all([
    supabase.from("hypothesis_runs").select("id, status, summary, cost_usd, error, created_at").eq("product_id", productId).eq("kind", "ideas").order("created_at", { ascending: false }).limit(5),
    supabase.from("creative_hypotheses").select("*").eq("product_id", productId).eq("source", "ideas").order("created_at", { ascending: false }).order("rank").limit(40),
    supabase.from("product_claims").select("id, claim_text, status").eq("product_id", productId),
    supabase.from("products").select("name, category").eq("id", productId).maybeSingle(),
  ]);
  const evidence = ideasRaw?.length ? await scoreEvidence(supabase, orgId, isSkincare(product?.category ?? null, product?.name ?? null)) : { brand: [], market: [] };
  const ideas = (ideasRaw ?? []) as Idea[];
  const ids = ideas.map((i) => i.id);
  const videoIds = Array.from(new Set(ideas.flatMap((i) => i.evidence_video_ids))).slice(0, 100);
  const [{ data: decisions }, { data: vids }, { data: testRows }] = await Promise.all([
    ids.length
      ? supabase.from("hypothesis_decisions").select("id, hypothesis_id, decision, edited_title, edited_hypothesis, note, created_at").in("hypothesis_id", ids).order("seq", { ascending: false })
      : Promise.resolve({ data: [] as Decision[] }),
    videoIds.length ? supabase.from("content_videos").select("id, caption").in("id", videoIds) : Promise.resolve({ data: [] as { id: string; caption: string | null }[] }),
    supabase.from("experiments").select("id, code, status, hypothesis_id").eq("product_id", productId).order("created_at"),
  ]);
  const approvedIds = new Set<string>();
  { const seen = new Set<string>(); for (const d of (decisions ?? []) as Decision[]) if (!seen.has(d.hypothesis_id)) { seen.add(d.hypothesis_id); if (d.decision === "approve") approvedIds.add(d.hypothesis_id); } }
  const historyOf0 = (id: string) => approvedIds.has(id);
  const pred = await predictionInputs(supabase, orgId, ideas.filter((i) => historyOf0(i.id)).map((i) => i.id));
  const checkOf = (i: Idea) => predictionCheck(i.sell_multiplier === null || i.sell_multiplier === undefined ? null : Number(i.sell_multiplier), pred.postsOf.get(i.id) ?? [], pred.shop);
  const testsOf = new Map<string, TestRef[]>();
  for (const t of (testRows ?? []) as (TestRef & { hypothesis_id: string })[]) testsOf.set(t.hypothesis_id, [...(testsOf.get(t.hypothesis_id) ?? []), t]);
  const historyOf = new Map<string, Decision[]>();
  for (const d of (decisions ?? []) as Decision[]) historyOf.set(d.hypothesis_id, [...(historyOf.get(d.hypothesis_id) ?? []), d]);
  const claims = new Map((claimRows ?? []).map((c) => [c.id as string, c as { claim_text: string; status: string }]));
  const videos = new Map((vids ?? []).map((v) => [v.id as string, v.caption as string | null]));

  const allRuns = (runs ?? []) as Run[];
  const latest = allRuns[0] ?? null;
  const working = latest?.status === "pending" || latest?.status === "running";
  // Best predicted sellers first (live "Will this sell?" score), then the AI's own order.
  const live = (i: Idea) => sellScore(i, evidence.brand, evidence.market).multiplier ?? 0;
  const byRun = (runId: string) => ideas.filter((i) => i.hypothesis_run_id === runId).sort((a, b) => live(b) - live(a) || a.rank - b.rank);
  const approvedEarlier = ideas.filter((i) => i.hypothesis_run_id !== latest?.id && historyOf.get(i.id)?.[0]?.decision === "approve");

  return (
    <section id="ideas" className="mt-12">
      <AutoRefresh active={working} />
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 className="text-xl font-semibold">Creative ideas to test</h2>
        <ActionForm action={requestHypotheses.bind(null, orgId, productId)}>
          <button disabled={working} className={`${buttonClass} text-sm`}>
            {working ? "Writing ideas…" : latest ? "Get fresh ideas" : "Get creative ideas"}
          </button>
        </ActionForm>
      </div>
      <p className="mt-1 text-sm opacity-70">
        Claude reads this fact sheet (verified claims only), your brand memory and what works in your content library (expert-checked labels count most),
        then suggests 2–4 test ideas. A safety check blocks ideas that use rejected claims, invented numbers, medical wording or
        your words to avoid. Nothing is used until you approve it. About 2–5 cents per run.
      </p>

      {latest && (
        <div className="mt-4">
          {working && <p className="rounded-xl border border-current/15 p-5 opacity-70">Claude is writing ideas… about 20–60 seconds.</p>}
          {latest.status === "failed" && <p className="text-red-600">That run didn&apos;t finish: {latest.error}</p>}
          {latest.status === "blocked" && <p className="text-amber-600">Paused: {latest.error}</p>}
          {latest.status === "completed" && (
            <>
              {latest.summary && <p className="text-sm">{latest.summary}</p>}
              <ul className="mt-4 space-y-4">
                {byRun(latest.id).map((idea, n) => (
                  <IdeaCard key={idea.id} position={n + 1} orgId={orgId} productId={productId} idea={idea} history={historyOf.get(idea.id) ?? []} claims={claims} videos={videos} tests={testsOf.get(idea.id) ?? []} evidence={evidence} check={checkOf(idea)} />
                ))}
              </ul>
              <p className="mt-3 text-xs opacity-60">
                Written {when(latest.created_at)}{latest.cost_usd !== null && ` · AI cost $${Number(latest.cost_usd).toFixed(4)}`}
              </p>
            </>
          )}
        </div>
      )}

      {approvedEarlier.length > 0 && (
        <details className="mt-6">
          <summary className="cursor-pointer text-sm font-medium">Approved ideas from earlier runs ({approvedEarlier.length})</summary>
          <ul className="mt-3 space-y-4">
            {approvedEarlier.map((idea) => (
              <IdeaCard key={idea.id} orgId={orgId} productId={productId} idea={idea} history={historyOf.get(idea.id) ?? []} claims={claims} videos={videos} tests={testsOf.get(idea.id) ?? []} evidence={evidence} check={checkOf(idea)} />
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
