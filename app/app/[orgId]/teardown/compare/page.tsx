import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { BrandTabs } from "@/components/brand-tabs";
import { WriteBriefForm } from "../../briefs/write-brief-form";
import { fmtSec, type ThemeKey, type ThemeResult } from "@/lib/teardown/schema";
import { beatsByMoment, compareRows, framesByMoment, kindLabel, MAX_COMPARE, MOMENTS, parseCompareIds, type Beat } from "@/lib/teardown/side-by-side";

export const metadata = { title: "Compare breakdowns · Meravo" };

const compact = (n: number) => new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(n);
const usd = (n: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(n);

type T = {
  id: string; video_ref: string; creator: string | null; caption: string | null; views: number; gmv_usd: number; engagement_rate: number | null;
  cohort: "top" | "weak" | "picked"; competitor_id: string | null; ad_id: string | null; status: string; duration_s: number | null;
  beats: Beat[]; themes: Partial<Record<ThemeKey, ThemeResult>>; summary: string | null; copy_this: string[]; created_at: string;
};

async function Compare({ params, searchParams }: { params: Promise<{ orgId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { orgId } = await params;
  const sp = await searchParams;
  const ids = parseCompareIds(sp.id ?? sp.ids);
  const onlyDiff = sp.diff === "1";
  const supabase = await createClient();
  const cols = "id, video_ref, creator, caption, views, gmv_usd, engagement_rate, cohort, competitor_id, ad_id, status, duration_s, beats, themes, summary, copy_this, created_at";
  const [{ data: org }, { data: chosen }, { data: all }, { data: products }] = await Promise.all([
    supabase.from("organizations").select("id, name, is_demo").eq("id", orgId).maybeSingle(),
    ids.length ? supabase.from("creative_teardowns").select(cols).eq("org_id", orgId).in("id", ids) : Promise.resolve({ data: [] }),
    supabase.from("creative_teardowns").select("id, video_ref, creator, caption, cohort, competitor_id, ad_id, engagement_rate, gmv_usd, created_at")
      .eq("org_id", orgId).eq("status", "completed").order("created_at", { ascending: false }).limit(120),
    supabase.from("products").select("id, name").eq("org_id", orgId).order("name").limit(200),
  ]);
  if (!org) notFound();
  const picked = ids.map((id) => ((chosen ?? []) as T[]).find((t) => t.id === id)).filter((t): t is T => !!t && t.status === "completed");

  // Stills for the chosen breakdowns (demo brand: shipped illustrations).
  const { data: frames } = picked.length
    ? await supabase.from("teardown_frames").select("teardown_id, n, at_s, storage_path").in("teardown_id", picked.map((t) => t.id)).order("n")
    : { data: [] };
  const paths = (frames ?? []).map((f) => f.storage_path as string);
  const { data: signed } = paths.length && !org.is_demo ? await supabase.storage.from("teardown-frames").createSignedUrls(paths, 3600) : { data: [] };
  const stills = (id: string) => (frames ?? []).filter((f) => f.teardown_id === id).map((f) => ({
    at: Number(f.at_s),
    url: org.is_demo ? `/demo/teardown/${id}/${f.n}.jpg` : (signed ?? []).find((s) => s.path === f.storage_path)?.signedUrl ?? null,
  }));
  const rows = compareRows(picked.map((t) => t.themes ?? {}));
  const shown = onlyDiff ? rows.filter((r) => r.differs) : rows;
  const seen = new Set<string>();
  const choices = ((all ?? []) as T[]).filter((t) => (seen.has(t.video_ref) ? false : (seen.add(t.video_ref), true)));
  const base = `/app/${orgId}/teardown/compare`;
  const query = (extra: Record<string, string>) => `${base}?${new URLSearchParams([...ids.map((i) => ["id", i]), ...Object.entries(extra)])}`;
  const grid = { gridTemplateColumns: `10rem repeat(${Math.max(picked.length, 1)}, minmax(14rem, 1fr))` };

  return (
    <>
      <BrandTabs orgId={orgId} orgName={org.name} active="teardown" />
      <p className="mt-4 text-sm"><Link href={`/app/${orgId}/teardown`} className="underline">All teardowns</Link></p>
      <h1 className="mt-3 text-3xl font-semibold tracking-tight">Compare breakdowns</h1>
      <p className="page-summary">
        {picked.length >= 2
          ? <><strong>{picked.length} breakdowns</strong> side by side · <strong>{rows.filter((r) => r.differs).length}</strong> of {rows.length} points differ</>
          : `Pick 2 to ${MAX_COMPARE} breakdowns to line them up by moment and point by point.`}
      </p>

      <details className="mt-5 rounded-xl border border-current/15 p-4" open={picked.length < 2}>
        <summary className="cursor-pointer font-medium">{picked.length < 2 ? "Pick 2 to 4 breakdowns" : "Change the picks"}</summary>
        {choices.length === 0 ? <p className="mt-2 text-sm opacity-80">No finished breakdowns yet. Use &ldquo;Break this down&rdquo; on Top content or the Content library.</p> : (
          <form action={base} className="mt-3">
            <ul className="grid gap-2 text-sm sm:grid-cols-2 lg:grid-cols-3">
              {choices.map((c) => (
                <li key={c.id}>
                  <label className="flex items-start gap-2">
                    <input type="checkbox" name="id" value={c.id} defaultChecked={ids.includes(c.id)} className="mt-1" />
                    <span><span className="text-xs font-semibold opacity-70">{kindLabel(c)}</span><br />
                      {c.creator ? `@${c.creator}` : "Unknown"} <span className="opacity-70">{c.caption ? `· ${c.caption.slice(0, 60)}` : ""}</span></span>
                  </label>
                </li>
              ))}
            </ul>
            <button className="secondary-button mt-3">Compare</button>
          </form>
        )}
      </details>

      {picked.length >= 2 && (
        <div className="mt-6 overflow-x-auto pb-4">
          <div className="grid min-w-max gap-x-4" style={grid}>
            <div />
            {picked.map((t) => (
              <div key={t.id} className="pb-3">
                <p className="text-xs font-semibold opacity-70">{kindLabel(t)}</p>
                <p className="mt-1 font-medium"><Link href={`/app/${orgId}/teardown/${t.id}`} className="underline">{t.creator ? `@${t.creator}` : "Unknown creator"}</Link></p>
                <p className="text-xs opacity-75 tabular-nums">
                  {t.ad_id ? "TikTok ad" : Number(t.gmv_usd) > 0 ? `${usd(Number(t.gmv_usd))} sales · ${compact(Number(t.views))} views` : `${compact(Number(t.views))} views`}
                  {t.duration_s ? ` · ${fmtSec(Number(t.duration_s))}` : ""}
                </p>
                {t.summary && <p className="mt-2 text-sm">{t.summary}</p>}
              </div>
            ))}

            {MOMENTS.map((m) => (
              <div key={m.key} className="contents">
                <div className="border-t border-current/15 py-3 text-sm font-semibold">{m.label}</div>
                {picked.map((t) => {
                  const f = framesByMoment(stills(t.id), t.duration_s)[m.key];
                  const b = beatsByMoment(t.beats ?? [], t.duration_s)[m.key];
                  return (
                    <div key={t.id} className="border-t border-current/15 py-3 text-sm">
                      {f.length > 0 && (
                        <div className="mb-2 flex gap-2">
                          {f.slice(0, 3).map((s) => (
                            <figure key={s.at} className="w-16">
                              <div className="aspect-[9/16] overflow-hidden rounded bg-current/10">
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                {s.url && <img src={s.url} alt={`Frame at ${fmtSec(s.at)}`} className="h-full w-full object-cover" />}
                              </div>
                              <figcaption className="text-center text-[11px] opacity-70">{fmtSec(s.at)}</figcaption>
                            </figure>
                          ))}
                        </div>
                      )}
                      {b.length === 0 ? <p className="opacity-60">—</p> : (
                        <ul className="space-y-1.5">
                          {b.slice(0, 4).map((x, i) => (
                            <li key={i}>
                              <span className="tabular-nums opacity-60">{fmtSec(x.start)}</span> {x.visual}
                              {x.spoken && <span className="block text-xs opacity-75">Says: “{x.spoken}”</span>}
                              {x.on_screen_text && <span className="block text-xs opacity-75">Text: “{x.on_screen_text}”</span>}
                            </li>
                          ))}
                          {b.length > 4 && <li className="text-xs opacity-60">+{b.length - 4} more moments</li>}
                        </ul>
                      )}
                    </div>
                  );
                })}
              </div>
            ))}

            <div className="border-t border-current/15 py-3 text-sm font-semibold">Worth copying</div>
            {picked.map((t) => (
              <div key={t.id} className="border-t border-current/15 py-3 text-sm">
                {t.copy_this?.length ? <ul className="list-disc space-y-1 pl-4">{t.copy_this.map((c) => <li key={c}>{c}</li>)}</ul> : <p className="opacity-60">—</p>}
              </div>
            ))}
          </div>

          <div className="mt-8 flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-xl font-semibold">Point by point</h2>
            <Link href={query(onlyDiff ? {} : { diff: "1" })} className="text-sm underline">{onlyDiff ? "Show every point" : "Show only the differences"}</Link>
          </div>
          <div className="mt-3 grid min-w-max gap-x-4 text-sm" style={grid}>
            {shown.map((r, i) => (
              <div key={`${r.theme}.${r.key}`} className={`contents ${r.differs ? "" : "opacity-70"}`}>
                <div className={`border-t border-current/10 py-2 ${r.differs ? "font-medium" : ""}`}>
                  {(i === 0 || shown[i - 1].theme !== r.theme) && <span className="block text-[11px] font-semibold opacity-60">{r.themeLabel}</span>}
                  {r.label}
                </div>
                {r.values.map((v, j) => <div key={j} className={`border-t border-current/10 py-2 ${r.differs ? "bg-amber-500/10 px-2" : "px-2"}`}>{v}</div>)}
              </div>
            ))}
          </div>
          {shown.length === 0 && <p className="mt-3 text-sm opacity-70">No differences: these breakdowns agree on every point.</p>}
        </div>
      )}
      {picked.length >= 2 && (
        <WriteBriefForm orgId={orgId} teardownIds={picked.map((t) => t.id)} products={(products ?? []) as { id: string; name: string }[]} isDemo={Boolean(org.is_demo)} />
      )}
    </>
  );
}

export default function ComparePage(props: PageProps<"/app/[orgId]/teardown/compare">) {
  return (
    <main id="workspace-content" tabIndex={-1} className="workspace-page">
      <Suspense fallback={<p className="opacity-70">Loading…</p>}>
        <Compare params={props.params} searchParams={props.searchParams} />
      </Suspense>
    </main>
  );
}
