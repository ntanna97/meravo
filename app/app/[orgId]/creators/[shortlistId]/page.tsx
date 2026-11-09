import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { ActionForm } from "@/components/action-form";
import { Status } from "@/components/status";
import { buttonClass, inputClass } from "@/lib/ui";
import { DIMENSIONS, draftBrief, draftOutreach, STAGES, TIERS, WEIGHTS, type Breakdown, type Dimension, type Stage, type Tier } from "@/lib/creators/match";
import { addToCampaign } from "../crm-actions";
import { AutoRefresh } from "../../products/import/[importId]/auto-refresh";
import { approveOutreach, moveStage } from "../actions";
import { ExportButton } from "./export-button";
import { PostSection, type CheckRow, type PostRow } from "./post-section";

export const metadata = { title: "Creator shortlist · Meravo" };

type MatchRow = {
  id: string; rank: number; score: number; tier: Tier; reasons: string[]; evidence_video_ids: string[];
  median_er: number | null; videos: number; breakdown: Breakdown | null;
  brand_creators: { id: string; handle: string; display_name: string | null; followers: number | null; verified: boolean | null; is_seller: boolean | null; bio: string | null } | null;
};
const fmt = (n: number | null) => (n === null ? "–" : new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(n));
const when = (s: string) => new Date(s).toLocaleString("en-US", { timeZone: "America/New_York", dateStyle: "medium", timeStyle: "short" });

async function Shortlist({
  params, searchParams,
}: {
  params: Promise<{ orgId: string; shortlistId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { orgId, shortlistId } = await params;
  const sp = await searchParams;
  const supabase = await createClient();
  const { data: sl } = await supabase
    .from("creator_shortlists")
    .select("id, status, candidates, matched, error, created_at, product_id, hypothesis_id, products(name), creative_hypotheses(title, hook_type, format, demo_style, cta, example_hook_line, creative_outline)")
    .eq("id", shortlistId)
    .eq("org_id", orgId)
    .maybeSingle();
  if (!sl) notFound();
  const product = sl.products as unknown as { name: string } | null;
  const idea = sl.creative_hypotheses as unknown as {
    title: string; hook_type: string | null; format: string | null; demo_style: string | null; cta: string | null;
    example_hook_line: string | null; creative_outline: string | null;
  } | null;

  const [{ data: org }, { data: matchRows }, { data: decision }, { data: claims }, { data: brand }] = await Promise.all([
    supabase.from("organizations").select("name").eq("id", orgId).maybeSingle(),
    supabase.from("creator_matches").select("id, rank, score, tier, reasons, evidence_video_ids, median_er, videos, breakdown, brand_creators(id, handle, display_name, followers, verified, is_seller, bio)").eq("shortlist_id", shortlistId).order("rank"),
    supabase.from("hypothesis_decisions").select("edited_title").eq("hypothesis_id", sl.hypothesis_id).order("seq", { ascending: false }).limit(1).maybeSingle(),
    supabase.from("product_claims").select("claim_text").eq("product_id", sl.product_id).eq("status", "verified"),
    supabase.from("brand_profiles").select("tone_of_voice, banned_phrases").eq("org_id", orgId).maybeSingle(),
  ]);
  const matches = (matchRows ?? []) as unknown as MatchRow[];
  const creatorIds = matches.map((m) => m.brand_creators?.id).filter((x): x is string => !!x);
  const videoIds = Array.from(new Set(matches.flatMap((m) => m.evidence_video_ids))).slice(0, 150);
  const [{ data: events }, { data: approvals }, { data: vids }, { data: postRows }, { data: camps }, { data: campMembers }, { data: rels }] = await Promise.all([
    creatorIds.length
      ? supabase.from("creator_pipeline_events").select("creator_id, stage, note, created_at").eq("product_id", sl.product_id).in("creator_id", creatorIds).order("seq", { ascending: false })
      : Promise.resolve({ data: [] as { creator_id: string; stage: Stage; note: string | null; created_at: string }[] }),
    creatorIds.length
      ? supabase.from("creator_outreach_approvals").select("creator_id, message, brief, created_at").eq("product_id", sl.product_id).in("creator_id", creatorIds).order("seq", { ascending: false })
      : Promise.resolve({ data: [] as { creator_id: string; message: string; brief: string; created_at: string }[] }),
    videoIds.length ? supabase.from("content_videos").select("id, caption").in("id", videoIds) : Promise.resolve({ data: [] as { id: string; caption: string | null }[] }),
    creatorIds.length
      ? supabase.from("creator_posts").select("id, creator_id, url, created_at").eq("product_id", sl.product_id).in("creator_id", creatorIds).order("created_at", { ascending: false })
      : Promise.resolve({ data: [] as (PostRow & { creator_id: string })[] }),
    supabase.from("affiliate_campaigns").select("id, name").eq("org_id", orgId).eq("product_id", sl.product_id).eq("status", "active").order("created_at", { ascending: false }),
    creatorIds.length ? supabase.from("campaign_creators").select("campaign_id, creator_id").in("creator_id", creatorIds) : Promise.resolve({ data: [] as { campaign_id: string; creator_id: string }[] }),
    creatorIds.length ? supabase.from("creator_relationships").select("creator_id, status").in("creator_id", creatorIds) : Promise.resolve({ data: [] as { creator_id: string; status: string }[] }),
  ]);
  const inCampaign = new Set((campMembers ?? []).map((m) => `${m.campaign_id}|${m.creator_id}`));
  const dncIds = new Set((rels ?? []).filter((r) => r.status === "do_not_contact").map((r) => r.creator_id as string));
  const posts = (postRows ?? []) as (PostRow & { creator_id: string })[];
  const { data: checkRows } = posts.length
    ? await supabase.from("post_checks").select("id, post_id, status, verdict, findings, summary, error, posted_by, created_at, completed_at").in("post_id", posts.map((p) => p.id)).order("created_at", { ascending: false })
    : { data: [] as CheckRow[] };
  const checks = (checkRows ?? []) as CheckRow[];
  const historyOf = new Map<string, { stage: Stage; note: string | null; created_at: string }[]>();
  for (const e of (events ?? []) as { creator_id: string; stage: Stage; note: string | null; created_at: string }[])
    historyOf.set(e.creator_id, [...(historyOf.get(e.creator_id) ?? []), e]);
  const approvalOf = new Map<string, { message: string; brief: string; created_at: string }>();
  for (const a of approvals ?? []) if (!approvalOf.has(a.creator_id)) approvalOf.set(a.creator_id, a);
  const captions = new Map((vids ?? []).map((v) => [v.id as string, v.caption as string | null]));

  const working = sl.status === "pending" || sl.status === "running";
  const checking = checks.some((c) => c.status === "pending" || c.status === "running");
  const ideaFull = idea ? { ...idea, title: decision?.edited_title ?? idea.title } : null;
  const draftBase = {
    brandName: org?.name ?? "Our brand", productName: product?.name ?? "our product",
    verifiedClaims: (claims ?? []).map((c) => c.claim_text as string), banned: (brand?.banned_phrases ?? []) as string[], tone: brand?.tone_of_voice ?? null,
  };
  const exportRows = matches.map((m) => {
    const c = m.brand_creators!;
    const appr = approvalOf.get(c.id);
    return {
      rank: m.rank, handle: `@${c.handle}`, profile: `https://www.tiktok.com/@${encodeURIComponent(c.handle)}`, name: c.display_name, followers: c.followers,
      size: TIERS[m.tier] ?? m.tier, score: m.score, stage: STAGES[historyOf.get(c.id)?.[0]?.stage ?? "found"],
      why: m.reasons.join("; "), approved_message: appr?.message ?? "", brief: appr?.brief ?? "",
    };
  });

  return (
    <>
      <AutoRefresh active={working || checking} />
      <p className="text-sm opacity-60">
        <Link href={`/app/${orgId}/creators`} className="underline">Creators</Link> ·{" "}
        <Link href={`/app/${orgId}/products/${sl.product_id}#idea-${sl.hypothesis_id}`} className="underline">{product?.name}</Link>
      </p>
      <div className="mt-3 flex flex-wrap items-baseline justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">Creators for &ldquo;{ideaFull?.title}&rdquo;</h1>
        <ExportButton rows={exportRows} fileName={`meravo-creators-${shortlistId.slice(0, 8)}.csv`} />
      </div>
      <p className="page-summary">
        {sl.status === "completed"
          ? <><strong>{matches.length} creator{matches.length === 1 ? "" : "s"}</strong> ranked for this idea · {approvalOf.size} message{approvalOf.size === 1 ? "" : "s"} approved</>
          : "Ranking creators from your content library for this idea"}
      </p>
      <details className="mt-2 text-sm">
        <summary className="text-sm underline">How this works</summary>
        <p className="mt-2 max-w-3xl opacity-80">
          Ranked by how well their videos fit this idea, how they perform, whether they cover your category, and credibility signals.
          Meravo never contacts anyone: approve a message, send it yourself (for example in TikTok Creator Marketplace), then record the stage here.
        </p>
      </details>
      {sp.approved === "1" && <p className="mt-4 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-2 text-sm">Message approved. Send it yourself, then mark the creator &ldquo;Invited&rdquo;.</p>}
      {working && <p className="mt-6 rounded-xl border border-current/15 p-5 opacity-70">The kitchen is scoring creators… a few seconds.</p>}
      {sl.status === "failed" && <p className="mt-6 text-red-600">That didn&apos;t finish: {sl.error}</p>}
      {sl.status === "completed" && matches.length === 0 && (
        <p className="mt-6 rounded-xl border border-current/15 p-5 text-sm opacity-70">
          No matching creators yet. Collect and label more videos in the Content library, then try again.
        </p>
      )}
      {sl.status === "completed" && <p className="mt-4 text-xs opacity-60">Looked at {sl.candidates} creators · showing the top {sl.matched}.</p>}

      <ul className="mt-4 space-y-4">
        {matches.map((m) => {
          const c = m.brand_creators!;
          const history = historyOf.get(c.id) ?? [];
          const stage: Stage = history[0]?.stage ?? "found";
          const appr = approvalOf.get(c.id);
          const draft = ideaFull ? { ...draftBase, creatorName: c.display_name, handle: c.handle, idea: ideaFull } : null;
          return (
            <li key={m.id} id={`c-${c.id}`} className="rounded-xl border border-current/15 p-5 text-sm">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="text-base font-semibold">
                  #{m.rank}{" "}
                  <Link href={`/app/${orgId}/creators/people/${c.id}`} className="underline">@{c.handle}</Link>
                  {dncIds.has(c.id) && <Status tone="urgent" className="ml-2 text-sm">Do not contact</Status>}
                  {c.display_name && <span className="font-normal opacity-70"> · {c.display_name}</span>}
                  {c.verified && " (verified)"}
                </p>
                <span className="flex flex-wrap items-baseline gap-3 text-xs">
                  <span><strong className="tabular-nums">{m.score}</strong><span className="opacity-75">/100 match</span></span>
                  <span className="opacity-80">{TIERS[m.tier] ?? m.tier} · {fmt(c.followers)} followers</span>
                  <Status tone={stage === "found" || stage === "declined" ? "neutral" : "good"} className={stage === "declined" ? "line-through" : ""}>{STAGES[stage]}</Status>
                </span>
              </div>
              {m.breakdown && (
                <p className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs opacity-80">
                  {(Object.keys(WEIGHTS) as Dimension[]).map((d) => <span key={d}>{DIMENSIONS[d]} {m.breakdown![d] ?? 0}/{WEIGHTS[d]}</span>)}
                </p>
              )}
              <ul className="mt-2 list-disc space-y-0.5 pl-5">{m.reasons.map((r, i) => <li key={i}>{r}</li>)}</ul>
              {!dncIds.has(c.id) && (camps ?? []).length > 0 && (() => {
                const open = (camps ?? []).filter((k) => !inCampaign.has(`${k.id}|${c.id}`));
                const joined = (camps ?? []).filter((k) => inCampaign.has(`${k.id}|${c.id}`));
                return (
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                    {joined.map((k) => <Status key={k.id} tone="accent">In {k.name}</Status>)}
                    {open.length > 0 && (
                      <ActionForm action={addToCampaign.bind(null, orgId, `/app/${orgId}/creators/${shortlistId}`)} className="flex items-center gap-2">
                        <input type="hidden" name="creator_id" value={c.id} />
                        <select name="campaign_id" defaultValue={open[0].id} aria-label="Campaign" className="rounded-lg border border-current/20 bg-transparent px-2 py-1">
                          {open.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}
                        </select>
                        <button className="rounded-lg border border-current/30 px-3 py-1 font-medium">Add to campaign</button>
                      </ActionForm>
                    )}
                  </div>
                );
              })()}
              {m.evidence_video_ids.length > 0 && (
                <p className="mt-2">
                  <span className="opacity-60">Their videos:</span>{" "}
                  {m.evidence_video_ids.map((v, i) => (
                    <span key={v}>{i > 0 && " · "}<Link href={`/app/${orgId}/library/${v}`} className="underline">{(captions.get(v) ?? "video").slice(0, 50) || "video"}</Link></span>
                  ))}
                </p>
              )}

              <details className="mt-3">
                <summary className="cursor-pointer font-medium">{appr ? "Approved message (edit to approve a new version)" : "Message + brief"}</summary>
                {draft && (
                  <ActionForm action={approveOutreach.bind(null, orgId, shortlistId, c.id, sl.product_id, sl.hypothesis_id)} className="mt-3 space-y-3">
                    <label className="flex flex-col gap-1">
                      <span className="opacity-70">Message (edit it, especially the offer)</span>
                      <textarea name="message" rows={9} maxLength={4000} defaultValue={appr?.message ?? draftOutreach(draft)} className={inputClass} />
                    </label>
                    <label className="flex flex-col gap-1">
                      <span className="opacity-70">Creative brief</span>
                      <textarea name="brief" rows={10} maxLength={8000} defaultValue={appr?.brief ?? draftBrief(draft)} className={inputClass} />
                    </label>
                    <button className={buttonClass}>Approve this message</button>
                    {appr && <p className="text-xs opacity-60">Last approved {when(appr.created_at)}.</p>}
                  </ActionForm>
                )}
              </details>

              <ActionForm action={moveStage.bind(null, orgId, shortlistId, c.id, sl.product_id, sl.hypothesis_id)} className="mt-3 flex flex-wrap items-end gap-2">
                <label className="flex flex-col gap-1">
                  <span className="opacity-70">Move to</span>
                  <select name="stage" defaultValue="" required className={inputClass}>
                    <option value="" disabled>Choose…</option>
                    {Object.entries(STAGES).filter(([k]) => k !== stage).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                </label>
                <input name="note" maxLength={1000} aria-label="Note (optional)" placeholder="Note (optional)" className={`${inputClass} max-w-xs`} />
                <button className="rounded-lg border border-current/30 px-4 py-2.5 font-medium">Save</button>
              </ActionForm>
              {(stage === "posted" || stage === "measured") && sl.hypothesis_id && (
                <PostSection
                  orgId={orgId} shortlistId={shortlistId} creatorId={c.id} productId={sl.product_id} hypothesisId={sl.hypothesis_id}
                  handle={c.handle} brand={org?.name ?? "Our brand"} product={product?.name ?? "our product"}
                  posts={posts.filter((p) => p.creator_id === c.id)} checks={checks}
                />
              )}
              {history.length > 0 && (
                <ol className="mt-2 space-y-0.5 text-xs opacity-60">
                  {history.map((h, i) => <li key={i}>{STAGES[h.stage]} · {when(h.created_at)}{h.note ? ` · “${h.note}”` : ""}</li>)}
                </ol>
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
}

export default function ShortlistPage(props: PageProps<"/app/[orgId]/creators/[shortlistId]">) {
  return (
    <main id="workspace-content" tabIndex={-1} className="workspace-page">
      <Suspense fallback={<p className="opacity-70">Loading creators…</p>}>
        <Shortlist params={props.params} searchParams={props.searchParams} />
      </Suspense>
    </main>
  );
}
