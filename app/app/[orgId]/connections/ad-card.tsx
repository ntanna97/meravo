import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import { inputClass } from "@/lib/ui";
import { feedById } from "@/lib/skills/feeds";
import { providerNames, type FeedState } from "@/lib/skills/load";
import { PROVIDERS, providerConfig, type Account, type ProviderId } from "@/lib/connect/providers";
import { chooseAccounts, connectAd, disconnectAd, syncNow } from "./ads-actions";

export type AdConnection = {
  provider: ProviderId;
  status: "checking" | "connected" | "needs_attention" | "disconnected";
  account_label: string | null;
  accounts: Account[];
  selected: string[];
  error: string | null;
  checked_at: string | null;
  synced_at: string | null;
  sync_status: "running" | "done" | "failed" | null;
  sync_note: string | null;
  token_expires_at: string | null;
};

const STATUS: Record<AdConnection["status"], string> = { connected: "Connected", checking: "Finishing…", needs_attention: "Needs attention", disconnected: "Not connected" };
const NOTICE: Record<string, string> = {
  verifying: "Approved. Meravo is finishing the connection and finding your accounts (about a minute). Refresh this page in a moment.",
  syncing: "Updating your reports. This takes a few minutes; your skills switch to the new numbers on their own.",
  disconnected: "Disconnected. Reports already pulled stay until you upload or connect again.",
  expired: "That approval expired or didn't match. Please click Connect again.",
  cancelled: "Connection cancelled. Nothing was saved.",
  queue: "Approved, but the background worker couldn't be reached. Please click Connect again.",
  setup: "This connection isn't switched on for Meravo yet.",
};
const when = (iso: string) => new Date(iso).toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/** One ad platform: status, what it fills, connect / choose account / update now / disconnect. */
export function AdCard({ orgId, id, conn, isOwner, demo, notice, states, skillsByFeed }: {
  orgId: string; id: ProviderId; conn: AdConnection | null; isOwner: boolean; demo: boolean; notice?: string;
  states: Map<string, FeedState>; skillsByFeed: Map<string, string[]>;
}) {
  const p = PROVIDERS[id];
  const available = !!providerConfig(id) && !!process.env.TRIGGER_SECRET_KEY;
  const status = conn?.status ?? "disconnected";
  const live = status === "connected" || status === "needs_attention";
  const skills = new Set(p.feeds.flatMap((f) => skillsByFeed.get(f) ?? []));
  const fromHere = p.feeds.filter((f) => states.get(f)?.source === "sync" && states.get(f)?.providers.includes(id)).length;
  return (
    <section id={id} className="scroll-mt-24 rounded-2xl border p-5" style={{ borderColor: "var(--border)", background: "var(--surface)" }} aria-labelledby={`title-${id}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 id={`title-${id}`} className="text-lg font-semibold">{p.name}</h3>
        <span className="rounded-full px-3 py-0.5 text-xs font-semibold" style={
          status === "connected" ? { background: "var(--pill-positive-bg)", color: "var(--pill-positive-ink)" }
            : status === "needs_attention" ? { background: "var(--pill-warning-bg)", color: "var(--pill-warning-ink)" }
              : { background: "var(--raised)", color: "var(--muted)" }}>
          {status === "disconnected" && !available ? "Coming soon" : STATUS[status]}
        </span>
      </div>
      <p className="mt-1 max-w-3xl text-sm" style={{ color: "var(--muted)" }}>{p.covers}</p>
      {notice && NOTICE[notice] && <p className="mt-3 rounded-lg border px-4 py-2 text-sm" style={{ borderColor: "var(--border)" }}>{NOTICE[notice]}</p>}

      {conn?.account_label && live && <p className="mt-3 text-sm"><span className="font-medium">{conn.account_label}</span></p>}
      {conn?.synced_at && live && (
        <p className="mt-1 text-xs" style={{ color: "var(--muted)" }}>
          Last updated {when(conn.synced_at)} · {fromHere} of {p.feeds.length} reports filled from here · updates every morning
          {conn.sync_status === "running" ? " · updating now…" : ""}
        </p>
      )}
      {conn?.error && <p className="mt-2 text-sm" style={{ color: "var(--negative)" }}>{conn.error}</p>}
      {conn?.sync_note && live && <p className="mt-2 text-xs" style={{ color: "var(--muted)" }}>{conn.sync_note}</p>}

      {!available ? (
        <p className="mt-3 text-sm" style={{ color: "var(--muted)" }}>
          Coming soon. Once {p.company} approves Meravo&apos;s app, this card switches on and you connect in one click, with no keys to enter.
          Until then, upload the reports on <Link href={`/app/${orgId}/data`} className="underline">Your data</Link>.
        </p>
      ) : demo ? (
        <p className="mt-3 text-sm" style={{ color: "var(--muted)" }}>Switched off for the demo brand.</p>
      ) : !isOwner ? (
        <p className="mt-3 text-sm" style={{ color: "var(--muted)" }}>Only this brand&apos;s owner can connect accounts.</p>
      ) : (
        <div className="mt-4 grid gap-3">
          {live && conn && conn.accounts.length > 0 && (
            <ActionForm action={chooseAccounts.bind(null, orgId, id)} className="flex flex-wrap items-end gap-3 text-sm">
              {p.kinds.map((k) => {
                const options = conn.accounts.filter((a) => a.kind === k.kind);
                if (!options.length) return null;
                return (
                  <label key={k.kind} className="flex min-w-0 flex-col gap-1">
                    <span className="font-medium">{k.label}</span>
                    <select name={k.kind} defaultValue={conn.selected.find((s) => s.startsWith(`${k.kind}:`)) ?? ""} className={`${inputClass} max-w-full sm:w-80`}>
                      <option value="">Don&apos;t pull</option>
                      {options.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                    </select>
                  </label>
                );
              })}
              <button className="secondary-button">Save and update</button>
            </ActionForm>
          )}
          {live && conn && conn.accounts.length > 0 && !conn.selected.length && (
            <p className="text-sm" style={{ color: "var(--pill-warning-ink)" }}>Choose which account to pull, then click Save and update.</p>
          )}
          <div className="flex flex-wrap gap-2">
            {status === "connected" && conn?.selected.length ? (
              <ActionForm action={syncNow.bind(null, orgId, id)}><button className="secondary-button" disabled={conn.sync_status === "running"}>Update now</button></ActionForm>
            ) : null}
            {status !== "checking" && (
              <ActionForm action={connectAd.bind(null, orgId, id)}>
                <button className={live ? "secondary-button" : "primary-button"}>{live ? "Reconnect" : `Connect ${p.company}`}</button>
              </ActionForm>
            )}
          </div>
          {!live && status !== "checking" && (
            <p className="text-xs" style={{ color: "var(--muted)" }}>
              You&apos;ll approve read-only access on {p.company}&apos;s own page ({p.scopes.map((s) => s.replace("https://www.googleapis.com/auth/", "")).join(", ")}). Meravo never changes bids, budgets or ads. {p.lasts}
            </p>
          )}
          {live && (
            <details className="text-sm">
              <summary className="cursor-pointer" style={{ color: "var(--muted)" }}>Disconnect</summary>
              <ActionForm action={disconnectAd.bind(null, orgId, id)} className="mt-2 flex flex-wrap items-center gap-3">
                <label><input type="checkbox" name="confirm" value="yes" required /> Remove Meravo&apos;s saved access for this brand</label>
                <button className="secondary-button">Disconnect</button>
              </ActionForm>
              <p className="mt-1 text-xs" style={{ color: "var(--muted)" }}>Reports already pulled stay. You can also remove Meravo in your {id === "google" ? "Google account (myaccount.google.com/permissions)" : `${p.company} account settings`}.</p>
            </details>
          )}
        </div>
      )}

      <details className="mt-4 text-sm">
        <summary className="cursor-pointer" style={{ color: "var(--muted)" }}>Fills {p.feeds.length} reports · used by {skills.size} skills</summary>
        <ul className="mt-2 grid gap-1">
          {p.feeds.map((f) => {
            const st = states.get(f);
            const from = st?.source === "sync" ? `from ${providerNames(st.providers)}` : st?.source === "upload" ? "your upload" : st?.source === "meravo" ? `your ${providerNames(st.providers)} data in Meravo` : "sample for now";
            return <li key={f}><Link href={`/app/${orgId}/data#${f}`} className="underline">{feedById(f)?.name ?? f}</Link> <span style={{ color: "var(--muted)" }}>· {from}</span></li>;
          })}
        </ul>
        {p.uploadOnly.length > 0 && (
          <p className="mt-2 text-xs" style={{ color: "var(--muted)" }}>
            {p.uploadOnly.map((f) => feedById(f)?.name ?? f).join(" and ")}: {p.company} doesn&apos;t offer {p.uploadOnly.length > 1 ? "these" : "this"} to apps, so upload the export on Your data.
          </p>
        )}
      </details>
    </section>
  );
}
