import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { FEEDS } from "@/lib/skills/feeds";
import { SKILLS } from "@/lib/skills/registry";
import { feedStates, stateOf } from "@/lib/skills/load";
import { FeedUpload } from "./feed-upload";

export const metadata = { title: "Data feeds · Meravo" };

async function Feeds({ params }: { params: Promise<{ orgId: string }> }) {
  const { orgId } = await params;
  const supabase = await createClient();
  const { data: org } = await supabase.from("organizations").select("id, name, is_demo").eq("id", orgId).maybeSingle();
  if (!org) notFound();
  const states = await feedStates(supabase, orgId);
  const platforms = [...new Set(FEEDS.map((f) => f.platform))];
  const mine = FEEDS.filter((f) => stateOf(states, f.id).source === "upload").length;
  return (
    <>
      <Link href={`/app/${orgId}/skills`} className="text-sm underline">← All skills</Link>
      <h1 className="mt-4 text-3xl font-semibold tracking-tight">Data feeds</h1>
      <p className="mt-2 max-w-2xl text-sm" style={{ color: "var(--muted)" }}>
        The reports your skills read. Direct connections to each ad platform are coming; until then, every feed runs on a sample account,
        and you can swap in your own export at any time. Download a sample to see the exact format each platform exports.
      </p>
      <p className="mt-3 text-sm">{mine} of {FEEDS.length} feeds use your data.</p>
      {platforms.map((p) => (
        <section key={p} className="mt-10">
          <h2 className="text-lg font-semibold">{p}</h2>
          <ul className="mt-4 grid gap-4">
            {FEEDS.filter((f) => f.platform === p).map((f) => {
              const st = stateOf(states, f.id);
              const users = SKILLS.filter((s) => s.run && s.feeds.includes(f.id));
              return (
                <li key={f.id} id={f.id} className="scroll-mt-24 rounded-2xl border p-5" style={{ borderColor: "var(--border)", background: "var(--surface)" }}>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="font-semibold">{f.name}</p>
                      <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>{f.howToExport}</p>
                    </div>
                    <span className="rounded-full px-2.5 py-1 text-xs" style={st.source === "upload"
                      ? { background: "var(--pill-positive-bg)", color: "var(--pill-positive-ink)" }
                      : { background: "var(--raised)", color: "var(--muted)" }}>
                      {st.source === "upload" ? `Your file: ${st.fileName} (${st.rows.toLocaleString()} rows)` : "Using the sample"}
                    </span>
                  </div>
                  <details className="mt-3 text-sm">
                    <summary className="cursor-pointer" style={{ color: "var(--muted)" }}>Columns Meravo reads ({f.columns.length})</summary>
                    <p className="mt-2">
                      {f.columns.map((c) => c.label + (c.optional ? " (optional)" : "")).join(" · ")}
                    </p>
                    <p className="mt-1 text-xs" style={{ color: "var(--muted)" }}>Any other columns in your file are ignored and never saved.</p>
                  </details>
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-4">
                    <FeedUpload orgId={orgId} feedId={f.id} usingUpload={st.source === "upload"} demo={Boolean(org.is_demo)} />
                    <div className="flex flex-wrap items-center gap-4 text-sm">
                      <a href={`/app/${orgId}/skills/data/sample/${f.id}`} className="underline">Download the sample</a>
                      <span className="rounded-full border px-2.5 py-1 text-xs" style={{ borderColor: "var(--border)", color: "var(--muted)" }} title="Direct connection coming soon">
                        Connect: {f.connector}, coming
                      </span>
                    </div>
                  </div>
                  {users.length > 0 && (
                    <p className="mt-3 text-xs" style={{ color: "var(--muted)" }}>
                      Used by:{" "}
                      {users.map((s, i) => (
                        <span key={s.slug}>{i > 0 && ", "}<Link href={`/app/${orgId}/skills/${s.slug}`} className="underline">{s.name}</Link></span>
                      ))}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </>
  );
}

export default function Page(props: { params: Promise<{ orgId: string }> }) {
  return (
    <Suspense fallback={<div className="page-loading" role="status">Loading data feeds…</div>}>
      <Feeds {...props} />
    </Suspense>
  );
}
