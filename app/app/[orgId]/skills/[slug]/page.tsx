import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { skillBySlug } from "@/lib/skills/registry";
import { feedById } from "@/lib/skills/feeds";
import { loadSkillData, providerNames } from "@/lib/skills/load";
import { SkillReport } from "@/components/skills/report";
import { Status } from "@/components/status";

async function SkillPage({ params }: { params: Promise<{ orgId: string; slug: string }> }) {
  const { orgId, slug } = await params;
  const skill = skillBySlug(slug);
  if (!skill) notFound();
  const supabase = await createClient();
  const { data: org } = await supabase.from("organizations").select("id, name, is_demo").eq("id", orgId).maybeSingle();
  if (!org) notFound();
  if (!skill.run) {
    return (
      <>
        <Link href={`/app/${orgId}/skills`} className="text-sm underline">← Ad account checks</Link>
        <h1 className="mt-4 text-3xl font-semibold tracking-tight">{skill.name}</h1>
        <p className="page-summary"><Status>Coming in batch {skill.batch}</Status> · {skill.blurb}</p>
      </>
    );
  }
  const { data, used } = await loadSkillData(supabase, org, skill.feeds);
  const result = skill.run(data);
  const sample = used.some((u) => u.source === "sample");
  const fixFirst = result.findings.filter((f) => f.severity === "high").length;
  return (
    <>
      <Link href={`/app/${orgId}/skills`} className="text-sm underline">← Ad account checks</Link>
      <div className="mt-4 flex flex-wrap items-baseline justify-between gap-3">
        <h1 className="text-3xl font-semibold tracking-tight">{skill.name}</h1>
        <p className="text-sm" style={{ color: "var(--muted)" }}>{skill.platforms}</p>
      </div>
      <p className="page-summary">
        <strong>{result.findings.length} {result.findings.length === 1 ? "thing" : "things"} to do</strong>
        {fixFirst ? ` · ${fixFirst} to fix first` : ""} · {sample ? "partly on a sample account" : "on your own data"}
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-2 text-xs">
        <span style={{ color: "var(--muted)" }}>Runs on:</span>
        {used.map((u) => (
          <Link key={u.feed} href={`/app/${orgId}/data#${u.feed}`} className="rounded-full border px-2.5 py-1 hover:border-current/40" style={{ borderColor: "var(--border)", background: u.source !== "sample" ? "var(--pill-positive-bg)" : "var(--surface)" }}>
            {feedById(u.feed)?.name ?? u.feed} · {u.source === "upload" ? `your file (${u.rows.toLocaleString()} rows)` : u.source === "sync" ? `from ${providerNames(u.providers)} (${u.rows.toLocaleString()} rows)` : u.source === "meravo" ? `from your ${providerNames(u.providers)} data in Meravo` : "sample"}
          </Link>
        ))}
      </div>
      {sample && (
        <p className="mt-4 rounded-xl px-4 py-3 text-sm" style={{ background: "var(--pill-warning-bg)", color: "var(--pill-warning-ink)" }}>
          Some of this runs on Meravo&apos;s sample account, not your numbers. Connect your ad accounts on{" "}
          <Link href={`/app/${orgId}/connections`} className="underline">Connections</Link>, or upload your exports on{" "}
          <Link href={`/app/${orgId}/data#ad-reports`} className="underline">Your data</Link>, to see your own results.
        </p>
      )}
      <div className="mt-8">
        <SkillReport result={result} />
      </div>
    </>
  );
}

export async function generateMetadata({ params }: { params: Promise<{ orgId: string; slug: string }> }) {
  const { slug } = await params;
  return { title: `${skillBySlug(slug)?.name ?? "Skill"} · Meravo` };
}

export default function Page(props: { params: Promise<{ orgId: string; slug: string }> }) {
  return (
    <main id="workspace-content" tabIndex={-1} className="workspace-page">
    <Suspense fallback={<p className="opacity-70" role="status">Running the skill…</p>}>
      <SkillPage {...props} />
    </Suspense>
    </main>
  );
}
