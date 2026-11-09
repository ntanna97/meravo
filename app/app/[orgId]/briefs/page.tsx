import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { BrandTabs } from "@/components/brand-tabs";
import { ActionForm } from "@/components/action-form";
import { buttonClass, inputClass } from "@/lib/ui";
import { label } from "@/lib/content/tags";
import { weekOf } from "@/lib/briefs/briefs";
import type { GuardFinding } from "@/lib/content/hypotheses";
import { AutoRefresh } from "../products/import/[importId]/auto-refresh";
import { DataLink } from "@/components/data-link";
import { decideHypothesis } from "../products/[productId]/hypothesis-actions";
import { createTestPlan } from "../tests/actions";
import { requestShortlist } from "../creators/actions";
import { requestWeeklyBriefs } from "./actions";
import { SellScoreBadge } from "@/components/sell-score";
import { Status } from "@/components/status";
import { sellScore, type Evidence } from "@/lib/market/score";
import { isSkincare } from "@/lib/market/patterns";
import { scoreEvidence } from "@/lib/market/client-data";
import { PredictionCheckLine } from "@/components/prediction-check";
import { predictionCheck, reportCard, type PredictionCheck } from "@/lib/market/prediction";
import { predictionInputs } from "@/lib/market/prediction-data";
import { PerK } from "@/components/per-k";
import { VideoThumb } from "@/components/video-thumb";

export const metadata = { title: "Weekly briefs · Meravo" };

const usd = (n: number | null | undefined) => (n === null || n === undefined ? "–" : new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: n < 100 ? 2 : 0 }).format(n));
const num = (n: number) => new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(n);
const prettyWeek = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" });

type Brief = {
  hook_variants: string[]; shot_list: string[]; creator_profile: string; target_gmv_per_1k: number;
  sales_evidence?: { overall_gmv_per_1k: number | null; top: { creator: string | null; caption: string | null; gmv: number; views: number; gmv_per_1k: number | null }[] };
};
type Idea = {
  id: string; product_id: string; hypothesis_run_id: string; rank: number; title: string; hypothesis: string; hook_type: string | null;
  format: string | null; demo_style: string | null; cta: string | null; example_hook_line: string | null; rationale: string | null;
  confidence: number | null; uncertainty: string | null; risks: string[]; guard_status: "ok" | "flagged" | "blocked";
  guard_findings: GuardFinding[]; brief: Brief | null; created_at: string;
};

function SalesPanel({ dims, overall, labelled, total }: { dims: { dim: "hook_type" | "format" | "demo_style"; name: string; rows: { value: string; videos: number; views: number; gmv_per_1k: number | null; lift: number | null }[] }[]; overall: number | null; labelled: number; total: number }) {
  return (
    <section className="mt-8 rounded-xl border border-current/15 p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 className="text-lg font-semibold">What&apos;s selling</h2>
        <p className="text-sm opacity-70">Typical: <PerK value={overall} size="sm" /> · {labelled} of {total} videos labelled</p>
      </div>
      <p className="mt-1 text-sm opacity-70">Sales per 1,000 views for each kind of video, compared with your typical video. Groups under 5 videos are a weak signal.</p>
      <p className="mt-1 text-xs opacity-60">Sales here are what TikTok credits to each video in your video performance export, over the whole period that export covers. Economics counts orders in the dates you pick, so the two totals won&apos;t match.</p>
      <div className="mt-4 grid gap-6 md:grid-cols-3">
        {dims.map((d, di) => {
          const max = Math.max(1, ...d.rows.map((r) => r.gmv_per_1k ?? 0));
          // When two groupings split the videos exactly the same way (every "Calls out a problem" video is also a
          // "Talking head"), showing both repeats the same numbers: say so once instead.
          const sig = (x: typeof d) => x.rows.map((r) => `${r.videos}:${r.views}:${r.gmv_per_1k}`).sort().join("|");
          const same = d.rows.length > 1 ? dims.slice(0, di).find((o) => sig(o) === sig(d)) : undefined;
          if (same) return (
            <div key={d.dim}>
              <h3 className="text-sm font-semibold">{d.name}</h3>
              <p className="mt-2 text-sm opacity-70">Lines up exactly with {same.name.toLowerCase()} in your videos, so the numbers are the same. Mix it up in your next briefs to learn which one matters.</p>
            </div>
          );
          return (
            <div key={d.dim}>
              <h3 className="text-sm font-semibold">{d.name}</h3>
              {d.rows.length === 0 ? <p className="mt-2 text-sm opacity-60">No labelled sales yet.</p> : (
                <ul className="mt-2 space-y-2 text-sm">
                  {d.rows.slice(0, 5).map((r) => (
                    <li key={r.value} title={`${r.videos} videos · ${num(r.views)} views`}>
                      <div className="flex justify-between gap-2">
                        <span className="truncate">{label(d.dim, r.value)}{r.videos < 5 ? " ·  weak" : ""}</span>
                        <span className="shrink-0 tabular-nums"><PerK value={r.gmv_per_1k} size="sm" />{r.lift !== null && <span className={r.lift >= 0 ? "text-emerald-700" : "text-amber-700"}> {r.lift >= 0 ? "+" : ""}{Math.round(r.lift * 100)}%</span>}</span>
                      </div>
                      <div className="mt-1 h-1.5 rounded bg-current/10"><div className="h-1.5 rounded bg-[var(--accent)]" style={{ width: `${Math.max(3, ((r.gmv_per_1k ?? 0) / max) * 100)}%` }} /></div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}

function BriefCard({ orgId, idea, decision, tests, shortlists, evidence, position, check }: { position?: number; check?: PredictionCheck; orgId: string; idea: Idea; decision: { decision: string; edited_title: string | null; edited_hypothesis: string | null } | null; tests: { id: string; code: string }[]; shortlists: string[]; evidence: { brand: Evidence[]; market: Evidence[] } }) {
  const b = idea.brief;
  const title = decision?.edited_title ?? idea.title;
  const approved = decision?.decision === "approve";
  return (
    <li id={`brief-${idea.id}`} className="rounded-xl border border-current/15 p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-xl font-semibold">Brief {position ?? idea.rank}: {title}</h3>
        <span className="text-xs font-medium">
          {approved ? <Status tone="good">Approved</Status>
            : decision?.decision === "reject" ? <Status tone="neutral">Rejected</Status>
            : idea.guard_status === "blocked" ? <Status tone="urgent">Blocked by safety check</Status>
            : <Status tone="warn">Waiting for your decision</Status>}
        </span>
      </div>
      <p className="mt-2">{decision?.edited_hypothesis ?? idea.hypothesis}</p>
      <SellScoreBadge score={sellScore(idea, evidence.brand, evidence.market)} />
      {decision?.decision === "approve" && check && <PredictionCheckLine check={check} />}

      {b && (
        <div className="mt-4 grid gap-5 md:grid-cols-2">
          <div>
            <p className="text-xs opacity-60">Opening lines to choose from</p>
            <ul className="mt-1 space-y-1 text-sm">{b.hook_variants.map((h, i) => <li key={i}>“{h}”</li>)}</ul>
            <p className="mt-4 text-xs opacity-60">Shot list</p>
            <ol className="mt-1 list-decimal space-y-1 pl-5 text-sm">{b.shot_list.map((s, i) => <li key={i}>{s}</li>)}</ol>
          </div>
          <div className="text-sm">
            <p className="text-xs opacity-60">Who should film it</p>
            <p className="mt-1">{b.creator_profile}</p>
            <p className="mt-4 text-xs opacity-60">The number to beat</p>
            <p className="mt-1"><PerK value={b.target_gmv_per_1k} size="md" /></p>
            <p className="mt-4 text-xs opacity-60">Format</p>
            <p className="mt-1">{label("hook_type", idea.hook_type)} hook · {label("format", idea.format)} · {label("demo_style", idea.demo_style)} · {label("cta", idea.cta)}</p>
          </div>
        </div>
      )}

      <details className="mt-4 text-sm">
        <summary className="cursor-pointer font-medium">Why this, and how sure we are</summary>
        {idea.rationale && <p className="mt-2">{idea.rationale}</p>}
        {b?.sales_evidence?.top?.length ? (
          <ul className="mt-2 space-y-1">
            {b.sales_evidence.top.map((t, i) => (
              <li key={i} className="flex items-center gap-3"><VideoThumb handle={t.creator} size="xs" /><span className="opacity-80">@{t.creator ?? "creator"}: {usd(t.gmv)} from {num(t.views)} views · <PerK value={t.gmv_per_1k} size="sm" /> — “{(t.caption ?? "").slice(0, 90)}”</span></li>
            ))}
          </ul>
        ) : null}
        <p className="mt-2">AI confidence {idea.confidence === null ? "–" : `${Math.round(Number(idea.confidence) * 100)}%`}{idea.uncertainty ? ` · ${idea.uncertainty}` : ""}</p>
        {idea.risks.length > 0 && <p className="mt-1">Risks: {idea.risks.join("; ")}</p>}
      </details>
      {idea.guard_findings.length > 0 && (
        <ul className="mt-3 space-y-1 text-sm">{idea.guard_findings.map((f, i) => <li key={i} className={f.level === "block" ? "text-red-700" : "text-amber-700"}><span className="font-semibold">{f.level === "block" ? "Blocked:" : "Check:"}</span> {f.message}</li>)}</ul>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-3">
        {!decision && idea.guard_status !== "blocked" && (
          <ActionForm action={decideHypothesis.bind(null, orgId, idea.product_id, idea.id)} className="flex flex-wrap items-center gap-2">
            <input type="hidden" name="return_to" value="briefs" />
            <input name="note" maxLength={1000} placeholder="Note for next week (optional)" className={`${inputClass} max-w-xs`} />
            <button name="decision" value="approve" className={buttonClass}>Approve brief</button>
            <button name="decision" value="reject" className="secondary-button">Reject</button>
          </ActionForm>
        )}
        {!decision && idea.guard_status === "blocked" && (
          <ActionForm action={decideHypothesis.bind(null, orgId, idea.product_id, idea.id)}>
            <input type="hidden" name="return_to" value="briefs" />
            <button name="decision" value="reject" className="secondary-button">Dismiss</button>
          </ActionForm>
        )}
        {approved && (
          <>
            <ActionForm action={requestShortlist.bind(null, orgId, idea.product_id, idea.id)}>
              <button className={buttonClass}>{shortlists.length ? "Find more creators" : "Find creators to film it"}</button>
            </ActionForm>
            <ActionForm action={createTestPlan.bind(null, orgId, idea.product_id, idea.id)}>
              <button className="secondary-button">Plan a test</button>
            </ActionForm>
            {shortlists.map((s) => <Link key={s} href={`/app/${orgId}/creators/${s}`} className="text-sm underline">Creator shortlist</Link>)}
            {tests.map((t) => <Link key={t.id} href={`/app/${orgId}/tests/${t.id}`} className="text-sm underline">{t.code}</Link>)}
          </>
        )}
      </div>
    </li>
  );
}

async function Briefs({
  params, searchParams,
}: {
  params: Promise<{ orgId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { orgId } = await params;
  const sp = await searchParams;
  const supabase = await createClient();
  const week = weekOf(new Date());

  const [{ data: org }, { data: products }, { data: videos }, { data: uploads }] = await Promise.all([
    supabase.from("organizations").select("id, name").eq("id", orgId).maybeSingle(),
    supabase.from("products").select("id, name, category").eq("org_id", orgId).order("created_at"),
    supabase.rpc("shop_videos_latest", { p_org: orgId, p_product: null }),
    supabase.from("commerce_uploads").select("id, file_name, status, saved_rows, period_start, period_end, error, created_at").eq("org_id", orgId).eq("kind", "shop_videos").order("created_at", { ascending: false }).limit(10),
  ]);
  if (!org) notFound();
  type V = { product_id: string | null; tiktok_id: string | null; views: number; gmv_usd: number; labelled: boolean };
  const vids = (videos ?? []) as V[];
  const salesBy = new Map<string, number>();
  for (const v of vids) if (v.product_id) salesBy.set(v.product_id, (salesBy.get(v.product_id) ?? 0) + Number(v.gmv_usd));
  const ranked = [...(products ?? [])].sort((a, b) => (salesBy.get(b.id) ?? 0) - (salesBy.get(a.id) ?? 0));
  const productId = typeof sp.product === "string" && ranked.some((p) => p.id === sp.product) ? sp.product : ranked[0]?.id ?? null;
  const totalViews = vids.reduce((s, v) => s + Number(v.views), 0);
  const totalGmv = vids.reduce((s, v) => s + Number(v.gmv_usd), 0);
  const overall = totalViews > 0 ? (totalGmv / totalViews) * 1000 : null;
  const labelled = vids.filter((v) => v.labelled).length;

  const dimsDef = [
    { dim: "hook_type" as const, name: "Hook" },
    { dim: "format" as const, name: "Format" },
    { dim: "demo_style" as const, name: "Demo" },
  ];
  const [patternRows, { data: runs }] = await Promise.all([
    Promise.all(dimsDef.map((d) => supabase.rpc("sales_patterns", { p_org: orgId, p_dimension: d.dim, p_product: null }))),
    productId
      ? supabase.from("hypothesis_runs").select("id, status, summary, week_of, error, created_at").eq("product_id", productId).eq("kind", "weekly_brief").order("created_at", { ascending: false }).limit(12)
      : Promise.resolve({ data: [] as { id: string; status: string; summary: string | null; week_of: string | null; error: string | null; created_at: string }[] }),
  ]);
  const dims = dimsDef.map((d, i) => ({ ...d, rows: ((patternRows[i].data ?? []) as { value: string; videos: number; views: number; gmv_per_1k: number | null; lift: number | null }[]).map((r) => ({ ...r, views: Number(r.views), gmv_per_1k: r.gmv_per_1k === null ? null : Number(r.gmv_per_1k), lift: r.lift === null ? null : Number(r.lift) })) }));

  const latest = runs?.[0] ?? null;
  const thisWeek = latest && latest.week_of === week ? latest : null;
  const working = latest?.status === "pending" || latest?.status === "running" || (uploads ?? []).some((u) => u.status === "pending" || u.status === "running");
  const runIds = (runs ?? []).map((r) => r.id);
  const { data: ideasRaw } = runIds.length
    ? await supabase.from("creative_hypotheses").select("id, product_id, hypothesis_run_id, rank, title, hypothesis, hook_type, format, demo_style, cta, example_hook_line, rationale, confidence, uncertainty, risks, guard_status, guard_findings, brief, created_at").in("hypothesis_run_id", runIds).order("rank")
    : { data: [] };
  const ideas = (ideasRaw ?? []) as Idea[];
  const ideaIds = ideas.map((i) => i.id);
  const [{ data: decisions }, { data: tests }, { data: shortlists }] = await Promise.all([
    ideaIds.length ? supabase.from("hypothesis_decisions").select("hypothesis_id, decision, edited_title, edited_hypothesis").in("hypothesis_id", ideaIds).order("seq", { ascending: false }) : Promise.resolve({ data: [] }),
    ideaIds.length ? supabase.from("experiments").select("id, code, hypothesis_id").in("hypothesis_id", ideaIds) : Promise.resolve({ data: [] }),
    ideaIds.length ? supabase.from("creator_shortlists").select("id, hypothesis_id").in("hypothesis_id", ideaIds) : Promise.resolve({ data: [] }),
  ]);
  const decisionOf = new Map<string, { decision: string; edited_title: string | null; edited_hypothesis: string | null }>();
  for (const d of (decisions ?? []) as { hypothesis_id: string; decision: string; edited_title: string | null; edited_hypothesis: string | null }[]) if (!decisionOf.has(d.hypothesis_id)) decisionOf.set(d.hypothesis_id, d);
  const testsOf = (id: string) => ((tests ?? []) as { id: string; code: string; hypothesis_id: string }[]).filter((t) => t.hypothesis_id === id);
  const listsOf = (id: string) => ((shortlists ?? []) as { id: string; hypothesis_id: string }[]).filter((t) => t.hypothesis_id === id).map((t) => t.id);
  const pastRuns = (runs ?? []).filter((r) => r.id !== thisWeek?.id && r.status === "completed");
  const { data: refRaw } = await supabase.from("reference_briefs").select("id, product_id, teardown_ids, status, title, guard_status, created_at")
    .eq("org_id", orgId).order("created_at", { ascending: false }).limit(20);
  const refBriefs = (refRaw ?? []) as { id: string; product_id: string; teardown_ids: string[]; status: string; title: string | null; guard_status: string | null }[];
  const { data: refDec } = refBriefs.length
    ? await supabase.from("reference_brief_decisions").select("brief_id, decision").in("brief_id", refBriefs.map((r) => r.id)).order("seq", { ascending: false })
    : { data: [] };
  const refDecision = new Map<string, string>();
  for (const d of refDec ?? []) if (!refDecision.has(d.brief_id as string)) refDecision.set(d.brief_id as string, d.decision as string);
  // Step 50: "Prediction vs what happened" on every approved idea or brief of this brand that has creator posts.
  const { data: allIdeas } = await supabase.from("creative_hypotheses").select("id, title, sell_multiplier").eq("org_id", orgId).order("created_at", { ascending: false }).limit(300);
  const { data: allDec } = (allIdeas ?? []).length
    ? await supabase.from("hypothesis_decisions").select("hypothesis_id, decision, edited_title").in("hypothesis_id", (allIdeas ?? []).map((i) => i.id)).order("seq", { ascending: false })
    : { data: [] };
  const newest = new Map<string, { decision: string; edited_title: string | null }>();
  for (const d of (allDec ?? []) as { hypothesis_id: string; decision: string; edited_title: string | null }[]) if (!newest.has(d.hypothesis_id)) newest.set(d.hypothesis_id, d);
  const approvedIdeas = (allIdeas ?? []).filter((i) => newest.get(i.id as string)?.decision === "approve");
  const pred = await predictionInputs(supabase, orgId, approvedIdeas.map((i) => i.id as string), vids.map((v) => ({ tiktok_id: v.tiktok_id, views: Number(v.views), gmv: Number(v.gmv_usd) })));
  const checkOf = new Map(approvedIdeas.map((i) => [i.id as string, predictionCheck(i.sell_multiplier === null ? null : Number(i.sell_multiplier), pred.postsOf.get(i.id as string) ?? [], pred.shop)]));
  const card = reportCard(approvedIdeas.map((i) => ({ title: newest.get(i.id as string)?.edited_title ?? (i.title as string), check: checkOf.get(i.id as string)! })));
  const heroProduct = ((products ?? []) as { id: string; name: string; category: string | null }[]).find((p) => p.id === productId);
  const evidence = ideas.length ? await scoreEvidence(supabase, orgId, isSkincare(heroProduct?.category ?? null, heroProduct?.name ?? null)) : { brand: [], market: [] };
  const productName = new Map(((products ?? []) as { id: string; name: string }[]).map((p) => [p.id, p.name]));
  const weekIdeas = thisWeek?.status === "completed" ? ideas.filter((i) => i.hypothesis_run_id === thisWeek.id) : [];
  const bestScore = weekIdeas.map((i) => sellScore(i, evidence.brand, evidence.market)).filter((s) => s.multiplier !== null)
    .sort((a, b) => b.multiplier! - a.multiplier!)[0] ?? null;

  return (
    <>
      <AutoRefresh active={working} />
      <BrandTabs orgId={orgId} orgName={org.name} active="briefs" />
      <div className="mt-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Weekly briefs</h1>
          <p className="page-summary">
            Week of {prettyWeek(week)} · {weekIdeas.length > 0 ? <><strong>{weekIdeas.length} brief{weekIdeas.length === 1 ? "" : "s"}</strong> ready</> : "no briefs yet"}
            {bestScore && <> · best predicted <strong>{bestScore.multiplier}×</strong> {bestScore.versus}</>}
          </p>
        </div>
      </div>

      {vids.length === 0 ? (
        <section className="mt-8 rounded-xl border border-current/15 p-5">
          <h2 className="text-lg font-semibold">Start with what sold</h2>
          <p className="mt-1 text-sm opacity-70">
            Upload your TikTok Shop video performance export: each video with its views, orders and sales. Briefs work without it, but
            they&apos;re much sharper with it.
          </p>
          <DataLink orgId={orgId} what="Seller Center → Analytics → Videos → Export, then drop it there." />
        </section>
      ) : (
        <SalesPanel dims={dims} overall={overall} labelled={labelled} total={vids.length} />
      )}

      <section className="mt-8">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2 className="text-2xl font-semibold">This week</h2>
          {ranked.length > 0 ? (
            <ActionForm action={requestWeeklyBriefs.bind(null, orgId)} className="flex flex-wrap items-center gap-2">
              <select name="product_id" defaultValue={productId ?? undefined} className={`${inputClass} max-w-xs`} aria-label="Hero product">
                {ranked.map((p) => <option key={p.id} value={p.id}>{p.name}{salesBy.get(p.id) ? ` · ${usd(salesBy.get(p.id) ?? 0)} from videos` : ""}</option>)}
              </select>
              <button disabled={working} className={buttonClass}>{working ? "Writing briefs…" : thisWeek ? "Write fresh briefs" : "Write this week's briefs"}</button>
            </ActionForm>
          ) : (
            <Link href={`/app/${orgId}/products`} className="secondary-button">Add a product first</Link>
          )}
        </div>
        {ranked.length > 1 && (
          <p className="mt-2 text-sm opacity-70">
            Showing: {ranked.map((p, i) => (
              <span key={p.id}>{i > 0 && " · "}<Link href={`?product=${p.id}`} className={p.id === productId ? "font-semibold" : "underline"}>{p.name}</Link></span>
            ))}
          </p>
        )}
        <p className="mt-1 text-xs opacity-60">Each set of briefs uses AI (about 3–6 cents) and only verified claims.</p>

        {latest?.status === "pending" || latest?.status === "running" ? (
          <p className="mt-6 rounded-xl border border-current/15 p-5 text-sm opacity-70">Claude is writing this week&apos;s briefs… about 30–60 seconds.</p>
        ) : latest?.status === "failed" ? (
          <p className="mt-6 text-sm text-red-700">The last run didn&apos;t finish: {latest.error}</p>
        ) : latest?.status === "blocked" ? (
          <p className="mt-6 text-sm text-amber-700">Paused: {latest.error}</p>
        ) : null}

        {thisWeek?.status === "completed" ? (
          <>
            {thisWeek.summary && <p className="mt-6 text-[15px]">{thisWeek.summary}</p>}
            <ul className="mt-4 space-y-5">
              {ideas.filter((i) => i.hypothesis_run_id === thisWeek.id)
                .sort((a, b) => (sellScore(b, evidence.brand, evidence.market).multiplier ?? 0) - (sellScore(a, evidence.brand, evidence.market).multiplier ?? 0) || a.rank - b.rank)
                .map((i, n) => (
                <BriefCard key={i.id} position={n + 1} orgId={orgId} idea={i} decision={decisionOf.get(i.id) ?? null} tests={testsOf(i.id)} shortlists={listsOf(i.id)} evidence={evidence} check={checkOf.get(i.id)} />
              ))}
            </ul>
          </>
        ) : !working && (
          <p className="mt-6 rounded-xl border border-current/15 p-5 text-sm opacity-70">No briefs yet this week for this product.</p>
        )}
      </section>

      {(card.judged > 0 || card.waiting > 0) && (
        <section className="mt-10 rounded-xl border border-current/15 p-5">
          <h2 className="text-lg font-semibold">Is the &ldquo;Will this sell?&rdquo; score right for you?</h2>
          {card.judged > 0 ? (
            <>
              <p className="mt-1 text-[15px]">
                On your own sales, it called above or below your average correctly for <strong>{card.right} of {card.judged}</strong> approved idea{card.judged === 1 ? "" : "s"} with results.
              </p>
              {card.misses.length > 0 && (
                <ul className="mt-2 space-y-1 text-sm">
                  {card.misses.map((m) => m.check.status === "ready" && (
                    <li key={m.title}>Missed: <span className="font-medium">{m.title}</span> · predicted {m.check.predicted}×, actually {m.check.actual}×</li>
                  ))}
                </ul>
              )}
            </>
          ) : <p className="mt-1 text-sm opacity-70">No results to judge yet.</p>}
          <p className="mt-2 text-xs opacity-60">
            {card.waiting > 0 && `${card.waiting} idea${card.waiting === 1 ? " is" : "s are"} waiting for more views or a newer video upload. `}
            Uses the score each idea got when it was written (no hindsight) and its creators&apos; videos in your TikTok Shop upload, compared with your other videos. Needs {new Intl.NumberFormat("en-US").format(10_000)}+ views per idea.
          </p>
        </section>
      )}

      <section className="mt-10">
        <h2 className="text-lg font-semibold">Briefs from videos you studied</h2>
        <p className="mt-1 text-sm opacity-70">
          Written from 1–4 breakdowns: pick videos on <Link href={`/app/${orgId}/discover`} className="underline">Top content</Link>, break them down,
          then use &ldquo;Write a brief&rdquo; on the <Link href={`/app/${orgId}/teardown/compare`} className="underline">compare page</Link>.
        </p>
        {refBriefs.length === 0 ? <p className="mt-3 text-sm opacity-60">None yet.</p> : (
          <ul className="mt-3 space-y-2 text-sm">
            {refBriefs.map((r) => (
              <li key={r.id} className="rounded-xl border border-current/15 p-3">
                <Link href={`/app/${orgId}/briefs/ref/${r.id}`} className="font-medium underline">{r.title ?? (r.status === "completed" ? "Brief" : "Writing…")}</Link>
                <span className="opacity-70"> · {productName.get(r.product_id) ?? "product"} · {(r.teardown_ids as string[]).length} reference{(r.teardown_ids as string[]).length === 1 ? "" : "s"} · {refDecision.get(r.id) === "approve" ? "approved" : refDecision.get(r.id) === "reject" ? "rejected" : r.status === "completed" ? (r.guard_status === "blocked" ? "blocked by the safety check" : "waiting for approval") : r.status}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {pastRuns.length > 0 && (
        <section className="mt-10">
          <h2 id="earlier" className="scroll-mt-24 text-lg font-semibold">Earlier weeks</h2>
          <ul className="mt-3 space-y-3 text-sm">
            {pastRuns.map((r) => (
              <li key={r.id} className="rounded-xl border border-current/15 p-4">
                <p className="font-medium">Week of {r.week_of ? prettyWeek(r.week_of) : "–"}</p>
                <ul className="mt-1 space-y-0.5">
                  {ideas.filter((i) => i.hypothesis_run_id === r.id).map((i) => {
                    const d = decisionOf.get(i.id);
                    return <li key={i.id}>{i.rank}. {d?.edited_title ?? i.title} <span className="opacity-60">· {d ? (d.decision === "approve" ? "approved" : "rejected") : "no decision"}</span></li>;
                  })}
                </ul>
              </li>
            ))}
          </ul>
        </section>
      )}

      {vids.length > 0 && (
        <section className="mt-10 rounded-xl border border-current/15 p-5">
          <h2 className="font-medium">Newer video performance export?</h2>
          <DataLink orgId={orgId} what="Drop it on Your data; briefs use the newest one." />
        </section>
      )}
      {(uploads ?? []).length > 0 && (
        <ul className="mt-4 space-y-1 text-xs opacity-70">
          {(uploads ?? []).map((u) => <li key={u.id}>{u.file_name} · {u.status}{u.status === "completed" ? ` · ${u.saved_rows} videos` : ""}{u.error ? ` · ${u.error}` : ""}</li>)}
        </ul>
      )}
    </>
  );
}

export default function BriefsPage(props: PageProps<"/app/[orgId]/briefs">) {
  return (
    <main id="workspace-content" tabIndex={-1} className="workspace-page">
      <Suspense fallback={<p className="opacity-70">Loading this week&apos;s briefs…</p>}>
        <Briefs params={props.params} searchParams={props.searchParams} />
      </Suspense>
    </main>
  );
}
