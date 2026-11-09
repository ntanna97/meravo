import { Suspense } from "react";
import { Status } from "@/components/status";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { BrandTabs } from "@/components/brand-tabs";
import { ActionForm } from "@/components/action-form";
import { inputClass } from "@/lib/ui";
import { fmtSec } from "@/lib/teardown/schema";
import { tiktokUrl } from "@/lib/teardown/compare";
import { kindLabel, MOMENTS } from "@/lib/teardown/side-by-side";
import { nearestFrame, type ReferenceBrief } from "@/lib/briefs/reference";
import { AutoRefresh } from "../../../products/import/[importId]/auto-refresh";
import { createShareLink, decideReferenceBrief, turnOffShareLink } from "../../reference-actions";
import { CopyLink } from "@/components/copy-link";
import { PrintButton } from "@/components/print-button";

export const metadata = { title: "Brief · Meravo" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const compact = (n: number) => new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(n);
const span = (a: number, b: number) => `${fmtSec(a)}–${fmtSec(b)}`;

type Ref = {
  id: string; cohort: string; competitor_id: string | null; ad_id: string | null; tiktok_id: string | null; creator: string | null; caption: string | null;
  views: number; gmv_usd: number; engagement_rate: number | null; duration_s: number | null; summary: string | null;
};

async function Brief({ params, searchParams }: { params: Promise<{ orgId: string; briefId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { orgId, briefId } = await params;
  const sp = await searchParams;
  if (!UUID.test(briefId)) notFound();
  const view = sp.view === "agency" ? "agency" : "creator";
  const supabase = await createClient();
  const [{ data: org }, { data: row }, { data: decisions }] = await Promise.all([
    supabase.from("organizations").select("name, is_demo").eq("id", orgId).maybeSingle(),
    supabase.from("reference_briefs").select("id, product_id, teardown_ids, status, title, brief, guard_status, guard_findings, claim_ids, error, created_at, completed_at")
      .eq("id", briefId).eq("org_id", orgId).maybeSingle(),
    supabase.from("reference_brief_decisions").select("decision, note, created_at").eq("brief_id", briefId).order("seq", { ascending: false }).limit(5),
  ]);
  if (!org || !row) notFound();
  const ids = row.teardown_ids as string[];
  const [{ data: product }, { data: refsRaw }, { data: frames }, { data: claims }] = await Promise.all([
    supabase.from("products").select("name").eq("id", row.product_id).maybeSingle(),
    supabase.from("creative_teardowns").select("id, cohort, competitor_id, ad_id, tiktok_id, creator, caption, views, gmv_usd, engagement_rate, duration_s, summary").in("id", ids),
    supabase.from("teardown_frames").select("teardown_id, n, at_s, storage_path").in("teardown_id", ids).order("n"),
    (row.claim_ids as string[]).length ? supabase.from("product_claims").select("id, claim_text").in("id", row.claim_ids as string[]) : Promise.resolve({ data: [] }),
  ]);
  const { data: shares } = await supabase.from("brief_shares").select("id, view, token, created_at, expires_at, revoked_at, open_count, last_opened_at")
    .eq("brief_id", briefId).order("created_at", { ascending: false }).limit(20);
  const refs = ids.map((id) => ((refsRaw ?? []) as Ref[]).find((r) => r.id === id)).filter((r): r is Ref => !!r);
  const adIds = refs.map((r) => r.ad_id).filter((x): x is string => !!x);
  const { data: ads } = adIds.length ? await supabase.from("top_ads").select("id, brand_name, details_url").in("id", adIds) : { data: [] };
  const paths = (frames ?? []).map((f) => f.storage_path as string);
  const { data: signed } = paths.length && !org.is_demo && view === "agency" ? await supabase.storage.from("teardown-frames").createSignedUrls(paths, 3600) : { data: [] };
  const stillsOf = (teardownId: string) => (frames ?? []).filter((f) => f.teardown_id === teardownId).map((f) => ({
    at: Number(f.at_s),
    url: org.is_demo ? `/demo/teardown/${teardownId}/${f.n}.jpg` : (signed ?? []).find((s) => s.path === f.storage_path)?.signedUrl ?? null,
  }));
  const link = (r: Ref) => (r.tiktok_id ? tiktokUrl(r.tiktok_id, r.creator) : ((ads ?? []).find((a) => a.id === r.ad_id)?.details_url as string | null) ?? null);
  const credit = (r: Ref, n: number) => `Reference ${n}: ${r.ad_id ? `ad by ${r.creator ?? "an advertiser"}` : `@${r.creator ?? "creator"}`} on TikTok`;

  const working = row.status === "pending" || row.status === "running";
  const b = row.brief as ReferenceBrief;
  const done = row.status === "completed" && b?.shot_list;
  const latest = (decisions ?? [])[0] ?? null;
  const findings = (row.guard_findings ?? []) as { level: string; message: string }[];
  const base = `/app/${orgId}/briefs/ref/${briefId}`;

  return (
    <>
      <AutoRefresh active={working} />
      <BrandTabs orgId={orgId} orgName={org.name} active="briefs" />
      <p className="mt-4 text-sm"><Link href={`/app/${orgId}/briefs`} className="underline">Briefs</Link></p>

      {working && <p className="mt-6 rounded-xl border border-current/15 p-5 text-sm" role="status">Writing the brief from {refs.length} breakdown{refs.length === 1 ? "" : "s"}… about 30 seconds.</p>}
      {(row.status === "failed" || row.status === "blocked") && <p className="mt-6 rounded-xl border border-amber-600/40 bg-amber-500/10 p-5 text-sm">This brief didn&apos;t get written: {row.error ?? "unknown reason"}</p>}

      {done && (
        <>
          <div className="mt-4 flex flex-wrap items-end justify-between gap-4">
            <div className="min-w-0">
              <p className="text-xs font-semibold opacity-70">
                Brief for {product?.name ?? "your product"} · {latest ? (latest.decision === "approve" ? <Status tone="good">Approved</Status> : <Status tone="neutral">Rejected</Status>) : <Status tone="warn">Waiting for approval</Status>}
              </p>
              <h1 className="mt-1 text-3xl font-semibold tracking-tight">{b.title}</h1>
              <p className="mt-2 max-w-3xl text-[15px]">{b.big_idea}</p>
              <p className="mt-1 text-sm opacity-75">About {Math.round(b.length_s)} seconds · {b.sound}</p>
            </div>
            <nav className="flex flex-wrap gap-2 print:hidden" aria-label="Brief version">
              <Link href={base} className={view === "creator" ? "primary-button" : "secondary-button"}>For a creator</Link>
              <Link href={`${base}?view=agency`} className={view === "agency" ? "primary-button" : "secondary-button"}>For an agency</Link>
              <PrintButton />
            </nav>
          </div>

          {row.guard_status !== "ok" && findings.length > 0 && (
            <section className={`mt-6 rounded-xl border p-4 text-sm ${row.guard_status === "blocked" ? "border-red-700/40 bg-red-600/10" : "border-amber-600/40 bg-amber-500/10"}`}>
              <p className="font-semibold">{row.guard_status === "blocked" ? "Safety check: blocked (can't be approved)" : "Safety check: please look at this"}</p>
              <ul className="mt-1 list-disc pl-5">{findings.map((f, i) => <li key={i}>{f.message}</li>)}</ul>
            </section>
          )}

          <section className="mt-8">
            <h2 className="text-lg font-semibold">Pick one opening line</h2>
            <ol className="mt-2 grid gap-2 sm:grid-cols-3">{b.hook_lines.map((h, i) => <li key={i} className="rounded-xl border border-current/15 p-3 text-[15px]">“{h}”</li>)}</ol>
          </section>

          <section className="mt-8">
            <h2 className="text-lg font-semibold">Shot list</h2>
            {MOMENTS.map((m) => {
              const shots = b.shot_list.filter((s) => s.moment === m.key);
              if (!shots.length) return null;
              return (
                <div key={m.key} className="mt-4">
                  <h3 className="text-xs font-semibold opacity-70">{m.label}</h3>
                  <ol className="mt-2 space-y-2">
                    {shots.map((s, i) => {
                      const r = s.ref ? refs[s.ref - 1] : null;
                      const still = view === "agency" && r ? nearestFrame(stillsOf(r.id), s.ref_at) : null;
                      return (
                        <li key={i} className="flex gap-4 rounded-xl border border-current/15 p-3 text-sm">
                          <p className="w-24 shrink-0 font-semibold tabular-nums">{span(s.from_s, s.to_s)}</p>
                          <div className="min-w-0 flex-1">
                            <p><span className="opacity-60">Show:</span> {s.show}</p>
                            {s.say && <p className="mt-1"><span className="opacity-60">Say:</span> “{s.say}”</p>}
                            {s.on_screen_text && <p className="mt-1"><span className="opacity-60">Text on screen:</span> “{s.on_screen_text}”</p>}
                            {view === "agency" && r && (
                              <p className="mt-1 text-xs opacity-70">Modelled on reference {s.ref}{s.ref_at !== null ? ` at ${fmtSec(s.ref_at)}` : ""} (@{r.creator ?? "creator"})</p>
                            )}
                          </div>
                          {still?.url && (
                            <figure className="w-16 shrink-0">
                              <div className="aspect-[9/16] overflow-hidden rounded bg-current/10">
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img src={still.url} alt={`Reference ${s.ref} at ${fmtSec(still.at)}`} className="h-full w-full object-cover" />
                              </div>
                              <figcaption className="text-center text-[10px] opacity-70">Ref {s.ref} · {fmtSec(still.at)}</figcaption>
                            </figure>
                          )}
                        </li>
                      );
                    })}
                  </ol>
                </div>
              );
            })}
          </section>

          <section className="mt-8 grid gap-4 md:grid-cols-2">
            <div className="rounded-xl border border-current/15 p-4 text-sm">
              <h2 className="font-semibold">Do</h2>
              <ul className="mt-2 list-disc space-y-1 pl-5">{b.dos.map((d, i) => <li key={i}>{d}</li>)}</ul>
            </div>
            <div className="rounded-xl border border-current/15 p-4 text-sm">
              <h2 className="font-semibold">Don&apos;t</h2>
              <ul className="mt-2 list-disc space-y-1 pl-5">{b.donts.map((d, i) => <li key={i}>{d}</li>)}</ul>
            </div>
          </section>
          <section className="mt-4 rounded-xl border border-current/15 p-4 text-sm">
            <h2 className="font-semibold">Make it yours</h2>
            <p className="mt-1">{b.make_it_yours}</p>
            <h2 className="mt-4 font-semibold">What you can say about the product</h2>
            {(claims ?? []).length ? <ul className="mt-1 list-disc pl-5">{(claims ?? []).map((c) => <li key={c.id as string}>{c.claim_text as string}</li>)}</ul>
              : <p className="mt-1 opacity-75">No product claims: talk about how it looks and feels to you, nothing more.</p>}
            {view === "agency" && <><h2 className="mt-4 font-semibold">Who should film it</h2><p className="mt-1">{b.creator_profile}</p></>}
          </section>

          {view === "agency" && (
            <>
              <section className="mt-8">
                <h2 className="text-lg font-semibold">Why this should work</h2>
                <ul className="mt-2 space-y-2 text-sm">
                  {b.why_it_works.map((w, i) => (
                    <li key={i} className="rounded-xl border border-current/15 p-3">
                      <span className="text-xs font-semibold opacity-60">{MOMENTS.find((m) => m.key === w.moment)?.label} · reference {w.refs.join(", ")}</span>
                      <p className="mt-1">{w.point}</p>
                    </li>
                  ))}
                </ul>
              </section>
              <section className="mt-8">
                <h2 className="text-lg font-semibold">References</h2>
                <p className="mt-1 text-sm opacity-75">Shown so you can study the structure. These videos and their frames belong to their creators: don&apos;t reuse them.</p>
                <div className="mt-3 grid gap-4 lg:grid-cols-2">
                  {refs.map((r, i) => {
                    const href = link(r);
                    return (
                      <article key={r.id} className="rounded-xl border border-current/15 p-4 text-sm">
                        <p className="text-xs font-semibold opacity-70">{kindLabel(r)}</p>
                        <p className="mt-1 font-medium">{credit(r, i + 1)}{href && <> · <a href={href} target="_blank" rel="noopener noreferrer" className="underline">watch the original ↗</a></>}</p>
                        <p className="mt-1 opacity-75 tabular-nums">
                          {r.ad_id ? "TikTok ad" : Number(r.gmv_usd) > 0 ? `$${Number(r.gmv_usd).toFixed(0)} sales · ${compact(Number(r.views))} views` : `${compact(Number(r.views))} views${r.engagement_rate !== null ? ` · ${(Number(r.engagement_rate) * 100).toFixed(1)}% engagement` : ""}`}
                          {r.duration_s ? ` · ${fmtSec(Number(r.duration_s))}` : ""}
                        </p>
                        {r.summary && <p className="mt-2">{r.summary}</p>}
                        <div className="mt-3 flex gap-2 overflow-x-auto">
                          {stillsOf(r.id).slice(0, 6).map((s) => (
                            <figure key={s.at} className="w-14 shrink-0">
                              <div className="aspect-[9/16] overflow-hidden rounded bg-current/10">
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                {s.url && <img src={s.url} alt={`Reference ${i + 1} at ${fmtSec(s.at)}`} className="h-full w-full object-cover" />}
                              </div>
                              <figcaption className="text-center text-[10px] opacity-70">{fmtSec(s.at)}</figcaption>
                            </figure>
                          ))}
                        </div>
                        <p className="mt-2 text-xs"><Link href={`/app/${orgId}/teardown/${r.id}`} className="underline">Full breakdown</Link></p>
                      </article>
                    );
                  })}
                </div>
              </section>
            </>
          )}

          {latest?.decision === "approve" && (
            <section id="share" className="mt-10 rounded-xl border border-current/15 p-5 print:hidden">
              <h2 className="text-lg font-semibold">Share it</h2>
              <p className="mt-1 text-sm opacity-75">
                A private link anyone can open without logging in: send it to a creator or an agency. Each link works for 30 days, and you can
                turn it off any time. If you reject this brief later, every link stops working.
              </p>
              <ActionForm action={createShareLink.bind(null, orgId, briefId)} className="mt-3 flex flex-wrap items-end gap-2 text-sm">
                <label className="flex flex-col gap-1"><span className="font-medium">Which version?</span>
                  <select name="view" defaultValue={view} className={inputClass}><option value="creator">For a creator</option><option value="agency">For an agency (with reference frames)</option></select></label>
                <button className="primary-button">Make a share link</button>
              </ActionForm>
              {(shares ?? []).length > 0 && (
                <ul className="mt-4 space-y-2 text-sm">
                  {(shares ?? []).map((l) => {
                    const live = !l.revoked_at && Date.parse(l.expires_at as string) > Date.parse(new Date().toISOString());
                    return (
                      <li key={l.id as string} className={`flex flex-wrap items-center gap-3 rounded-lg border border-current/15 p-2 ${live ? "" : "opacity-60"}`}>
                        <span className="w-28 shrink-0 font-medium">{l.view === "agency" ? "Agency" : "Creator"} version</span>
                        {live ? <CopyLink path={`/b/${l.token as string}`} /> : <span className="flex-1">{l.revoked_at ? "Turned off" : "Expired"}</span>}
                        <span className="text-xs opacity-75">Opened {l.open_count as number}×{live ? ` · until ${new Date(l.expires_at as string).toLocaleDateString("en-US", { month: "short", day: "numeric" })}` : ""}</span>
                        {live && (
                          <ActionForm action={turnOffShareLink.bind(null, orgId, briefId, l.id as string)}>
                            <button className="text-xs underline">Turn off</button>
                          </ActionForm>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          )}

          <section className="mt-10 rounded-xl border border-current/15 p-5 print:hidden">
            <h2 className="text-lg font-semibold">Approve this brief</h2>
            <p className="mt-1 text-sm opacity-75">Only an approved brief can be shared with a creator or agency. {latest ? `Latest decision: ${latest.decision === "approve" ? "approved" : "rejected"}${latest.note ? ` (“${latest.note}”)` : ""}.` : ""}</p>
            {row.guard_status === "blocked" ? (
              <p className="mt-3 text-sm text-red-800">The safety check blocked this brief. Write a new one from the same breakdowns.</p>
            ) : (
              <div className="mt-3 flex flex-wrap gap-3">
                <ActionForm action={decideReferenceBrief.bind(null, orgId, briefId, "approve")} className="flex flex-wrap items-end gap-2">
                  <input name="note" maxLength={1000} placeholder="Note (optional)" className={inputClass} />
                  <button className="primary-button">Approve</button>
                </ActionForm>
                <ActionForm action={decideReferenceBrief.bind(null, orgId, briefId, "reject")}>
                  <button className="secondary-button">Reject</button>
                </ActionForm>
              </div>
            )}
          </section>
        </>
      )}
    </>
  );
}

export default function ReferenceBriefPage(props: PageProps<"/app/[orgId]/briefs/ref/[briefId]">) {
  return (
    <main id="workspace-content" tabIndex={-1} className="workspace-page">
      <Suspense fallback={<p className="opacity-70">Loading the brief…</p>}>
        <Brief params={props.params} searchParams={props.searchParams} />
      </Suspense>
    </main>
  );
}
