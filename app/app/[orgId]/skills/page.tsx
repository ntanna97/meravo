import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { GROUPS, SKILLS } from "@/lib/skills/registry";
import { feedStatesWithMeravo, stateOf } from "@/lib/skills/load";
import { HEADLINE_SKILLS } from "@/lib/skills/headline-pick";

export const metadata = { title: "Ad account checks · Meravo" };

async function Skills({ params }: { params: Promise<{ orgId: string }> }) {
  const { orgId } = await params;
  const supabase = await createClient();
  const { data: org } = await supabase.from("organizations").select("id, name, is_demo").eq("id", orgId).maybeSingle();
  if (!org) notFound();
  const states = await feedStatesWithMeravo(supabase, org);
  const live = SKILLS.filter((s) => s.run).length;
  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Ad account checks</h1>
          <p className="mt-2 max-w-2xl text-sm" style={{ color: "var(--muted)" }}>
            49 checks on your Google, Meta, TikTok, LinkedIn and Reddit ads, your tracking and your search visibility. Each one finds what to
            fix and shows the money involved. Checks marked &ldquo;Sample data&rdquo; run on a realistic sample account until you connect your
            accounts on <Link href={`/app/${orgId}/connections`} className="underline">Connections</Link> or drop their reports on{" "}
            <Link href={`/app/${orgId}/data#ad-reports`} className="underline">Your data</Link>. Your TikTok Ads spend and Brand memory are used automatically.
          </p>
        </div>
        <p className="text-sm" style={{ color: "var(--muted)" }}>{live} of {SKILLS.length} live</p>
      </div>
      {[{ g: "Start here", only: HEADLINE_SKILLS }, ...GROUPS.map((g) => ({ g, only: null as string[] | null }))].map(({ g, only }) => {
        const list = (only ? HEADLINE_SKILLS.map((x) => SKILLS.find((s) => s.slug === x)!).filter(Boolean) : SKILLS.filter((s) => s.group === g)).sort((a, b) => Number(!a.run) - Number(!b.run));
        if (!list.length) return null;
        return (
          <section key={g} className="mt-10">
            <h2 className="text-lg font-semibold">{g}</h2>
            {only && <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>The six that most often find money in the first week. Their biggest findings also show on Today.</p>}
            <ul className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {list.map((s) => {
                const mine = s.feeds.some((f) => stateOf(states, f).source !== "sample");
                const body = (
                  <>
                    <div className="flex items-start justify-between gap-3">
                      <p className="font-semibold">{s.name}</p>
                      <span className="shrink-0 rounded-full px-2 py-0.5 text-xs" style={s.run
                        ? { background: "var(--pill-positive-bg)", color: "var(--pill-positive-ink)" }
                        : { background: "var(--raised)", color: "var(--muted)" }}>
                        {s.run ? (mine ? "Your data" : "Sample data") : `Batch ${s.batch}`}
                      </span>
                    </div>
                    <p className="mt-1 text-xs" style={{ color: "var(--muted)" }}>{s.platforms}</p>
                    <p className="mt-2 text-sm">{s.blurb}</p>
                  </>
                );
                return (
                  <li key={s.slug}>
                    {s.run ? (
                      <Link href={`/app/${orgId}/skills/${s.slug}`} className="block h-full rounded-2xl border p-4 transition-colors hover:border-current/40" style={{ borderColor: "var(--border)", background: "var(--surface)" }}>{body}</Link>
                    ) : (
                      <div className="h-full rounded-2xl border p-4 opacity-70" style={{ borderColor: "var(--border)" }}>{body}</div>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </>
  );
}

export default function Page(props: { params: Promise<{ orgId: string }> }) {
  return (
    <Suspense fallback={<div className="page-loading" role="status">Loading skills…</div>}>
      <Skills {...props} />
    </Suspense>
  );
}
