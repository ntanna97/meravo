import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { ActionForm } from "@/components/action-form";
import { inputClass } from "@/lib/ui";
import { SELECT, type Finding } from "@/lib/teardown/compare";
import { addCompetitor, collectCompetitor, requestTeardowns } from "./actions";
import { Findings } from "./findings";

type Competitor = { id: string; name: string; handle: string; active: boolean };
type Run = { id: string; competitor_id: string; status: string; planned: number; done: number; failed: number; findings: Finding[]; error: string | null; completed_at: string | null };
type Coll = { id: string; competitor_id: string; status: string; found_count: number | null; error: string | null; created_at: string };
type Card = { id: string; competitor_id: string; video_ref: string; creator: string | null; caption: string | null; views: number; engagement_rate: number | null; status: string; summary: string | null };

const compact = (n: number) => new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(n);

/** Competitor teardowns: watch rival TikTok accounts, break down their most-engaging videos, and compare with yours. */
export async function Competitors({ orgId, isDemo }: { orgId: string; isDemo: boolean }) {
  const supabase = await createClient();
  const [{ data: comps }, { data: runs }, { data: colls }, { data: cards }] = await Promise.all([
    supabase.from("brand_competitors").select("id, name, handle, active").eq("org_id", orgId).eq("active", true).order("created_at"),
    supabase.from("teardown_runs").select("id, competitor_id, status, planned, done, failed, findings, error, completed_at").eq("org_id", orgId).not("competitor_id", "is", null).order("created_at", { ascending: false }).limit(30),
    supabase.from("content_collections").select("id, competitor_id, status, found_count, error, created_at").eq("org_id", orgId).not("competitor_id", "is", null).order("created_at", { ascending: false }).limit(30),
    supabase.from("creative_teardowns").select("id, competitor_id, video_ref, creator, caption, views, engagement_rate, status, summary").eq("org_id", orgId).not("competitor_id", "is", null).order("created_at", { ascending: false }).limit(120),
  ]);
  const list = (comps ?? []) as Competitor[];

  return (
    <section id="competitors" className="mt-12 border-t border-current/15 pt-8">
      <h2 className="text-2xl font-semibold">Competitors</h2>
      <p className="mt-2 max-w-3xl text-sm opacity-80">
        Add rival brands&apos; TikTok accounts. Meravo collects their most popular public videos, breaks down their top {SELECT.competitorTop} the
        same way as yours, and shows what their winners do that your best videos don&apos;t. Which competitors you watch stays private to your brand.
      </p>

      {!isDemo && (
        <ActionForm action={addCompetitor.bind(null, orgId)} className="mt-4 flex flex-wrap items-end gap-2">
          <label className="text-sm">
            <span className="block font-medium">TikTok username</span>
            <input name="handle" required placeholder="@rivalbrand" className={`${inputClass} mt-1 w-56`} />
          </label>
          <label className="text-sm">
            <span className="block font-medium">Name (optional)</span>
            <input name="name" placeholder="Rival Brand" className={`${inputClass} mt-1 w-56`} />
          </label>
          <button className="secondary-button">Add competitor</button>
        </ActionForm>
      )}

      {list.length === 0 ? (
        <p className="mt-4 text-sm opacity-80">{isDemo ? "Switched off in the demo." : "No competitors yet."}</p>
      ) : (
        <ul className="mt-6 space-y-6">
          {list.map((c) => {
            const run = ((runs ?? []) as Run[]).find((r) => r.competitor_id === c.id) ?? null;
            const withFindings = ((runs ?? []) as Run[]).find((r) => r.competitor_id === c.id && r.status === "completed" && r.findings.length > 0) ?? null;
            const coll = ((colls ?? []) as Coll[]).find((x) => x.competitor_id === c.id) ?? null;
            const seen = new Set<string>();
            const theirs = ((cards ?? []) as Card[]).filter((t) => t.competitor_id === c.id && (seen.has(t.video_ref) ? false : (seen.add(t.video_ref), true)));
            const collecting = coll?.status === "pending" || coll?.status === "running";
            const breaking = run?.status === "pending" || run?.status === "running";
            return (
              <li key={c.id} className="rounded-xl border border-current/15 p-5">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <h3 className="text-lg font-semibold">{c.name}</h3>
                    <a href={`https://www.tiktok.com/@${c.handle}`} target="_blank" rel="noopener noreferrer" className="text-sm underline">@{c.handle}</a>
                    <p className="mt-1 text-sm opacity-80">
                      {collecting ? "Collecting their videos…" : coll?.status === "completed" ? `${coll.found_count ?? 0} videos collected.` : coll?.status === "failed" ? `Collection failed: ${coll.error}` : "No videos collected yet."}
                      {breaking && run ? ` Breaking down: ${run.done + run.failed} of ${run.planned || "…"} done.` : ""}
                      {run?.status === "blocked" || run?.status === "failed" ? ` Last breakdown: ${run.error}` : ""}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <ActionForm action={collectCompetitor.bind(null, orgId, c.id)}>
                      <button className="secondary-button" disabled={collecting}>{coll ? "Refresh their videos" : "Collect their videos"}</button>
                    </ActionForm>
                    <ActionForm action={requestTeardowns.bind(null, orgId, c.id)}>
                      <button className="primary-button" disabled={breaking || coll?.status !== "completed"}>Break down their top {SELECT.competitorTop}</button>
                    </ActionForm>
                  </div>
                </div>
                <p className="mt-2 text-xs opacity-70">Collecting costs a few cents. A breakdown is about 10 cents a video, inside your monthly budgets.</p>

                {withFindings ? (
                  <div className="mt-4">
                    <h4 className="font-semibold">What their best videos do that yours don&apos;t</h4>
                    <Findings findings={withFindings.findings} basis="engagement" names={[`${c.name}'s best`, "Your best"]} />
                  </div>
                ) : run?.status === "completed" ? (
                  <p className="mt-4 text-sm opacity-80">
                    To compare, Meravo also needs teardowns of your own best videos (above). Break down your videos, then this competitor again.
                  </p>
                ) : null}

                {theirs.length > 0 && (
                  <ul className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                    {theirs.map((t) => (
                      <li key={t.id}>
                        <Link href={`/app/${orgId}/teardown/${t.id}`} className="block rounded-lg border border-current/15 p-3 text-sm hover:bg-current/5">
                          <p className="truncate font-medium">{t.caption ?? `@${t.creator ?? c.handle}`}</p>
                          <p className="mt-0.5 tabular-nums opacity-80">
                            {compact(Number(t.views))} views{t.engagement_rate !== null ? ` · ${(Number(t.engagement_rate) * 100).toFixed(1)}% engagement` : ""}
                          </p>
                          {t.status === "completed" && t.summary && <p className="mt-1 line-clamp-2 text-xs opacity-80">{t.summary}</p>}
                          {t.status !== "completed" && <p className="mt-1 text-xs opacity-70">{t.status === "running" ? "Breaking down…" : "Didn't finish"}</p>}
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
