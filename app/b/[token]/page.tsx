import { Suspense } from "react";
import { createClient } from "@/lib/supabase/server";
import { PrintButton } from "@/components/print-button";
import { fmtSec } from "@/lib/teardown/schema";
import { tiktokUrl } from "@/lib/teardown/compare";
import { MOMENTS } from "@/lib/teardown/side-by-side";
import { nearestFrame, type ReferenceBrief } from "@/lib/briefs/reference";

export const metadata = { title: "Creative brief", robots: { index: false, follow: false }, referrer: "no-referrer" as const };

type SharedRef = {
  n: number; id: string; cohort: string; competitor: boolean; ad: boolean; creator: string | null; tiktok_id: string | null; details_url: string | null;
  views: number; gmv_usd: number; engagement_rate: number | null; duration_s: number | null; summary: string | null;
  frames: { at: number; n: number; path: string }[];
};
type Shared = {
  view: "creator" | "agency"; expires_at: string; brand: string; is_demo: boolean; product: string; title: string | null;
  brief: ReferenceBrief; claims: string[]; refs: SharedRef[];
};

const compact = (n: number) => new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(n);
const span = (a: number, b: number) => `${fmtSec(a)}–${fmtSec(b)}`;

// Public page behind a brief's share link. No sign-in. Everything comes from public.shared_brief(token), which
// only answers for a live link to a brief that is still approved.
async function Body({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const supabase = await createClient();
  const { data } = /^[a-f0-9]{64}$/.test(token) ? await supabase.rpc("shared_brief", { p_token: token }) : { data: null };
  const s = data as Shared | null;
  if (!s || !s.brief?.shot_list) {
    return (
      <div className="mx-auto max-w-md py-20 text-center">
        <h1 className="text-2xl font-semibold">This link isn&apos;t working</h1>
        <p className="mt-3 opacity-80">It may have been turned off or expired. Ask the brand for a new one.</p>
      </div>
    );
  }
  const b = s.brief;
  const agency = s.view === "agency";

  // Reference frames (agency version only): signed links while the share is live; the demo brand ships illustrations.
  const paths = agency && !s.is_demo ? s.refs.flatMap((r) => r.frames.map((f) => f.path)) : [];
  const { data: signed } = paths.length ? await supabase.storage.from("teardown-frames").createSignedUrls(paths, 3600) : { data: [] };
  const stills = (r: SharedRef) => r.frames.map((f) => ({
    at: Number(f.at),
    url: s.is_demo ? `/demo/teardown/${r.id}/${f.n}.jpg` : (signed ?? []).find((x) => x.path === f.path)?.signedUrl ?? null,
  }));
  const refLink = (r: SharedRef) => (r.tiktok_id ? tiktokUrl(r.tiktok_id, r.creator) : r.details_url);
  const credit = (r: SharedRef) => (r.ad ? `ad by ${r.creator ?? "an advertiser"}` : `@${r.creator ?? "creator"}`);

  return (
    <article className="mx-auto max-w-3xl">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-current/15 pb-5">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-[0.14em] opacity-70">{s.brand} · brief for {s.product} · {agency ? "agency version" : "creator version"}</p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight">{s.title ?? b.title}</h1>
          <p className="mt-2 text-[15px]">{b.big_idea}</p>
          <p className="mt-1 text-sm opacity-75">About {Math.round(b.length_s)} seconds · {b.sound}</p>
        </div>
        <PrintButton />
      </header>

      <section className="mt-6 break-inside-avoid">
        <h2 className="text-lg font-semibold">Pick one opening line</h2>
        <ol className="mt-2 grid gap-2 sm:grid-cols-3">{b.hook_lines.map((h, i) => <li key={i} className="rounded-xl border border-current/15 p-3">“{h}”</li>)}</ol>
      </section>

      <section className="mt-8">
        <h2 className="text-lg font-semibold">Shot list</h2>
        {MOMENTS.map((m) => {
          const shots = b.shot_list.filter((x) => x.moment === m.key);
          if (!shots.length) return null;
          return (
            <div key={m.key} className="mt-4">
              <h3 className="text-xs font-semibold uppercase tracking-[0.12em] opacity-70">{m.label}</h3>
              <ol className="mt-2 space-y-2">
                {shots.map((x, i) => {
                  const r = agency && x.ref ? s.refs.find((y) => y.n === x.ref) ?? null : null;
                  const still = r ? nearestFrame(stills(r), x.ref_at) : null;
                  return (
                    <li key={i} className="flex break-inside-avoid gap-4 rounded-xl border border-current/15 p-3 text-sm">
                      <p className="w-24 shrink-0 font-semibold tabular-nums">{span(x.from_s, x.to_s)}</p>
                      <div className="min-w-0 flex-1">
                        <p><span className="opacity-60">Show:</span> {x.show}</p>
                        {x.say && <p className="mt-1"><span className="opacity-60">Say:</span> “{x.say}”</p>}
                        {x.on_screen_text && <p className="mt-1"><span className="opacity-60">Text on screen:</span> “{x.on_screen_text}”</p>}
                        {r && <p className="mt-1 text-xs opacity-70">Modelled on reference {x.ref}{x.ref_at !== null ? ` at ${fmtSec(x.ref_at)}` : ""} ({credit(r)})</p>}
                      </div>
                      {still?.url && (
                        <figure className="w-16 shrink-0">
                          <div className="aspect-[9/16] overflow-hidden rounded bg-current/10">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={still.url} alt={`Reference ${x.ref} at ${fmtSec(still.at)}`} className="h-full w-full object-cover" />
                          </div>
                          <figcaption className="text-center text-[10px] opacity-70">{credit(r!)}</figcaption>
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

      <section className="mt-8 grid gap-4 break-inside-avoid md:grid-cols-2">
        <div className="rounded-xl border border-current/15 p-4 text-sm">
          <h2 className="font-semibold">Do</h2>
          <ul className="mt-2 list-disc space-y-1 pl-5">{b.dos.map((d, i) => <li key={i}>{d}</li>)}</ul>
        </div>
        <div className="rounded-xl border border-current/15 p-4 text-sm">
          <h2 className="font-semibold">Don&apos;t</h2>
          <ul className="mt-2 list-disc space-y-1 pl-5">{b.donts.map((d, i) => <li key={i}>{d}</li>)}</ul>
        </div>
      </section>
      <section className="mt-4 break-inside-avoid rounded-xl border border-current/15 p-4 text-sm">
        <h2 className="font-semibold">Make it yours</h2>
        <p className="mt-1">{b.make_it_yours}</p>
        <h2 className="mt-4 font-semibold">What you can say about the product</h2>
        {s.claims.length ? <ul className="mt-1 list-disc pl-5">{s.claims.map((c, i) => <li key={i}>{c}</li>)}</ul>
          : <p className="mt-1 opacity-75">No product claims: talk about how it looks and feels to you, nothing more.</p>}
        <p className="mt-3 text-xs opacity-75">Please don&apos;t add other claims about results, ingredients or health. Disclose the partnership as TikTok requires.</p>
        {agency && b.creator_profile && <><h2 className="mt-4 font-semibold">Who should film it</h2><p className="mt-1">{b.creator_profile}</p></>}
      </section>

      {agency && b.why_it_works?.length > 0 && (
        <section className="mt-8 break-inside-avoid">
          <h2 className="text-lg font-semibold">Why this should work</h2>
          <ul className="mt-2 space-y-2 text-sm">
            {b.why_it_works.map((w, i) => (
              <li key={i} className="rounded-xl border border-current/15 p-3">
                <span className="text-xs font-semibold uppercase tracking-[0.1em] opacity-60">{MOMENTS.find((m) => m.key === w.moment)?.label} · reference {w.refs.join(", ")}</span>
                <p className="mt-1">{w.point}</p>
              </li>
            ))}
          </ul>
        </section>
      )}

      {agency && s.refs.length > 0 && (
        <section className="mt-8">
          <h2 className="text-lg font-semibold">References</h2>
          <p className="mt-1 text-sm opacity-75">For studying the structure only. These videos and frames belong to their creators: don&apos;t reuse them.</p>
          <div className="mt-3 grid gap-4 sm:grid-cols-2">
            {s.refs.map((r) => {
              const href = refLink(r);
              return (
                <div key={r.id} className="break-inside-avoid rounded-xl border border-current/15 p-4 text-sm">
                  <p className="font-medium">Reference {r.n}: {credit(r)} on TikTok{href && <> · <a href={href} target="_blank" rel="noopener noreferrer" className="underline">original ↗</a></>}</p>
                  <p className="mt-1 opacity-75 tabular-nums">
                    {r.ad ? "TikTok ad" : Number(r.gmv_usd) > 0 ? `$${Number(r.gmv_usd).toFixed(0)} sales · ${compact(Number(r.views))} views` : `${compact(Number(r.views))} views${r.engagement_rate !== null ? ` · ${(Number(r.engagement_rate) * 100).toFixed(1)}% engagement` : ""}`}
                    {r.duration_s ? ` · ${fmtSec(Number(r.duration_s))}` : ""}
                  </p>
                  {r.summary && <p className="mt-2">{r.summary}</p>}
                  <div className="mt-3 flex gap-2 overflow-x-auto">
                    {stills(r).slice(0, 6).map((f) => (
                      <figure key={f.at} className="w-14 shrink-0">
                        <div className="aspect-[9/16] overflow-hidden rounded bg-current/10">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          {f.url && <img src={f.url} alt={`Reference ${r.n} at ${fmtSec(f.at)}`} className="h-full w-full object-cover" />}
                        </div>
                        <figcaption className="text-center text-[10px] opacity-70">{fmtSec(f.at)}</figcaption>
                      </figure>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      <footer className="mt-10 border-t border-current/15 pt-4 text-xs opacity-70">
        Shared by {s.brand} with Meravo. This link works until {new Date(s.expires_at).toLocaleDateString("en-US", { dateStyle: "medium" })} unless the brand turns it off.
        Meravo is independent and not affiliated with TikTok.
      </footer>
    </article>
  );
}

export default function SharedBriefPage(props: PageProps<"/b/[token]">) {
  return (
    <main className="px-4 py-10 sm:px-6">
      <Suspense fallback={<p className="text-center opacity-70">Loading the brief…</p>}>
        <Body params={props.params} />
      </Suspense>
    </main>
  );
}
