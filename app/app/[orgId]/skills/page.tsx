import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { GROUPS, SKILLS } from "@/lib/skills/registry";
import { feedStatesWithMeravo, stateOf } from "@/lib/skills/load";
import { HEADLINE_SKILLS } from "@/lib/skills/headline-pick";
import { Status } from "@/components/status";

export const metadata = { title: "Ad account checks · Meravo" };

async function Skills({ params }: { params: Promise<{ orgId: string }> }) {
  const { orgId } = await params;
  const supabase = await createClient();
  const { data: org } = await supabase.from("organizations").select("id, name, is_demo").eq("id", orgId).maybeSingle();
  if (!org) notFound();
  const states = await feedStatesWithMeravo(supabase, org);
  const live = SKILLS.filter((s) => s.run).length;
  const onYours = SKILLS.filter((s) => s.run && s.feeds.some((f) => stateOf(states, f).source !== "sample")).length;
  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Ad account checks</h1>
          <p className="page-summary">
            <strong>{onYours} of {live}</strong> live checks use your data · the rest use a sample until you{" "}
            <Link href={`/app/${orgId}/connections`} className="underline">connect</Link> or{" "}
            <Link href={`/app/${orgId}/data#ad-reports`} className="underline">upload</Link>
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
                      <Status tone={s.run ? (mine ? "good" : "neutral") : "neutral"} className="shrink-0">
                        {s.run ? (mine ? "Your data" : "Sample data") : `Batch ${s.batch}`}
                      </Status>
                    </div>
                    <p className="mt-1 text-xs" style={{ color: "var(--muted)" }}>{s.platforms}</p>
                    <p className="mt-2 text-sm">{s.blurb}</p>
                  </>
                );
                return (
                  <li key={s.slug}>
                    {s.run ? (
                      <Link href={`/app/${orgId}/skills/${s.slug}`} className="block h-full rounded-xl border border-current/15 p-4 transition-colors">{body}</Link>
                    ) : (
                      <div className="h-full rounded-xl border border-current/15 p-4 opacity-70">{body}</div>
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
    <main id="workspace-content" tabIndex={-1} className="workspace-page">
    <Suspense fallback={<p className="opacity-70" role="status">Loading skills…</p>}>
      <Skills {...props} />
    </Suspense>
    </main>
  );
}
