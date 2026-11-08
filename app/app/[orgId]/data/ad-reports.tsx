import Link from "next/link";
import { FEEDS } from "@/lib/skills/feeds";
import { SKILLS } from "@/lib/skills/registry";
import { isReal, providerNames, stateOf, type FeedState } from "@/lib/skills/load";
import { PROVIDERS, providersForFeed } from "@/lib/connect/providers";
import { FeedUpload } from "../skills/data/feed-upload";
import { HashOpener } from "@/components/hash-opener";

/** The 28 ad reports the Skills read, grouped by platform: where each one comes from, its columns, a sample,
 *  and an upload button (the drop zone above recognises them too). */
export function AdReports({ orgId, demo, states }: { orgId: string; demo: boolean; states: Map<string, FeedState & { id: string | null; ids: string[] }> }) {
  const platforms = [...new Set(FEEDS.map((f) => f.platform))];
  const mine = FEEDS.filter((f) => isReal(stateOf(states, f.id))).length;
  return (
    <section id="ad-reports" className="mt-10 scroll-mt-24">
      <HashOpener />
      <h2 className="text-2xl font-semibold tracking-tight">Ad reports for the skills</h2>
      <p className="mt-2 max-w-3xl text-sm" style={{ color: "var(--muted)" }}>
        {mine} of {FEEDS.length} use your data. Each report fills in one of three ways: a connected ad platform updates it every morning
        (<Link href={`/app/${orgId}/connections`} className="underline">Connections</Link>), you drop the platform&apos;s export above, or the
        skills use Meravo&apos;s sample account until you do. Open a platform to see its reports, the exact columns, and a sample file.
      </p>
      {platforms.map((p) => (
        <details key={p} className="mt-4 rounded-2xl border p-4" style={{ borderColor: "var(--border)" }}>
          <summary className="cursor-pointer text-base font-semibold">
            {p} <span className="text-sm font-normal" style={{ color: "var(--muted)" }}>· {FEEDS.filter((f) => f.platform === p).filter((f) => isReal(stateOf(states, f.id))).length} of {FEEDS.filter((f) => f.platform === p).length} use your data</span>
          </summary>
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
                    <span className="rounded-full px-2.5 py-1 text-xs" style={isReal(st)
                      ? { background: "var(--pill-positive-bg)", color: "var(--pill-positive-ink)" }
                      : { background: "var(--raised)", color: "var(--muted)" }}>
                      {st.source === "upload" ? `Your file: ${st.fileName} (${st.rows.toLocaleString()} rows)`
                        : st.source === "sync" ? `From ${providerNames(st.providers)} · ${st.rows.toLocaleString()} rows · updated ${new Date(st.at!).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "America/New_York" })}`
                        : st.source === "meravo" ? `Built from your ${providerNames(st.providers)} data in Meravo · ${st.rows.toLocaleString()} rows`
                        : "Using the sample"}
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
                    <FeedUpload orgId={orgId} feedId={f.id} usingUpload={st.source === "upload"} demo={demo} />
                    <div className="flex flex-wrap items-center gap-4 text-sm">
                      <a href={`/app/${orgId}/skills/data/sample/${f.id}`} className="underline">Download the sample</a>
                      {providersForFeed(f.id).length > 0 ? (
                        <Link href={`/app/${orgId}/connections#${providersForFeed(f.id)[0]}`} className="rounded-full border px-2.5 py-1 text-xs hover:border-current/40" style={{ borderColor: "var(--border)" }}>
                          Fills itself when you connect {providersForFeed(f.id).map((p) => PROVIDERS[p].company).join(" or ")}
                        </Link>
                      ) : (
                        <span className="rounded-full border px-2.5 py-1 text-xs" style={{ borderColor: "var(--border)", color: "var(--muted)" }}>Upload only for now</span>
                      )}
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
        </details>
      ))}
    </section>
  );
}
