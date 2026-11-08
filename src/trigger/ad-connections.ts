import { logger, schedules, task } from "@trigger.dev/sdk";
import { withOrg, withWorker } from "../../lib/db/worker";
import { AccessLost, exchangeCode } from "../../lib/connect/api";
import { listAccounts, pull, saveFeeds } from "../../lib/connect/pull";
import { feedById } from "../../lib/skills/feeds";
import { isProviderId, missingScopes, PROVIDERS, reconcileSelection, type ProviderId } from "../../lib/connect/providers";

const safe = (err: unknown) => (err instanceof Error ? err.message : "Unknown error").slice(0, 300);

async function lose(orgId: string, id: ProviderId, reason: string) {
  await withOrg(orgId, (tx) => tx`select private.ad_forget(${orgId}::uuid, ${id}, ${reason})`).catch(() => undefined);
}

// Finishes an approval: swaps the code for tokens, checks permissions, lists the ad accounts / Analytics
// properties the login can reach (auto-picks when there's only one), then runs the first sync.
export const verifyAdConnection = task({
  id: "verify-ad-connection",
  maxDuration: 300,
  concurrency: { perKey: 1 },
  retry: { maxAttempts: 1 },
  run: async ({ orgId, provider, attemptId }: { orgId: string; provider: string; attemptId: string }) => {
    if (!isProviderId(provider)) throw new Error("Unknown platform");
    const fail = (msg: string) => withOrg(orgId, (tx) => tx`update public.ad_connections set status = 'needs_attention', error = ${msg}, checked_at = now(), updated_at = now() where org_id = ${orgId} and provider = ${provider}`).catch(() => undefined);
    try {
      const t = await exchangeCode(orgId, provider, attemptId);
      const found = await listAccounts(orgId, provider);
      const missing = [...missingScopes(provider, t.scope), ...(found.missing ?? [])];
      const [conn] = await withOrg(orgId, (tx) => tx`select selected from public.ad_connections where org_id = ${orgId} and provider = ${provider}`);
      const selected = reconcileSelection(found.accounts, (conn?.selected as string[] | undefined) ?? []);
      const problem = missing.length ? `Missing permissions: ${missing.join(", ")}. Connect again and approve all of them.`
        : found.accounts.length === 0 ? `This login can't see any ${PROVIDERS[provider].kinds.map((k) => k.label.toLowerCase()).join(" or ")}. Connect with a login that has access.` : null;
      await withOrg(orgId, (tx) => tx`
        update public.ad_connections set status = ${problem ? "needs_attention" : "connected"}, error = ${problem},
          accounts = ${tx.json(found.accounts as never)}, selected = ${selected}, scopes = ${t.scope.slice(0, 500) || null},
          account_label = ${found.accounts.filter((a) => selected.includes(a.id)).map((a) => a.name).join(" · ").slice(0, 200) || null},
          sync_note = ${found.notes.join(" ").slice(0, 500) || null}, checked_at = now(), updated_at = now()
        where org_id = ${orgId} and provider = ${provider}`);
      if (!problem && selected.length) await syncAds.trigger({ orgId, provider }, { concurrencyKey: `${orgId}-${provider}`, tags: [`org_${orgId}`] });
      return { connected: !problem, accounts: found.accounts.length, selected: selected.length };
    } catch (err) {
      if (err instanceof AccessLost) await lose(orgId, provider, err.message);
      else await fail(safe(err));
      throw err;
    }
  },
});

// Pulls the reports for the chosen accounts and saves them as synced Skills feeds.
export const syncAds = task({
  id: "sync-ads",
  maxDuration: 900,
  // One sync per brand × platform at a time, at most 5 overall (platform rate limits).
  concurrency: { perKey: 1, total: 5 },
  retry: { maxAttempts: 2 },
  run: async ({ orgId, provider }: { orgId: string; provider: string }) => {
    if (!isProviderId(provider)) throw new Error("Unknown platform");
    const [conn] = await withOrg(orgId, (tx) => tx`
      update public.ad_connections set sync_status = 'running', updated_at = now()
      where org_id = ${orgId} and provider = ${provider} and status = 'connected'
      returning selected, token_expires_at`);
    if (!conn) return { skipped: "not connected" };
    const selected = conn.selected as string[];
    if (!selected.length) return { skipped: "no account chosen" };
    try {
      const result = await pull(orgId, provider, selected);
      const { saved, rows } = await saveFeeds(orgId, provider, result);
      // Meta approvals run out after ~60 days: warn a week ahead.
      const exp = conn.token_expires_at ? new Date(conn.token_expires_at as string).getTime() : null;
      const soon = exp && exp - Date.now() < 7 * 86_400_000 ? `Your Meta approval runs out on ${new Date(exp).toLocaleDateString("en-US", { dateStyle: "medium" })}. Click Reconnect to keep the daily updates going.` : null;
      const note = [soon, result.notes.length ? `Some reports couldn't be read: ${result.notes.map((x) => x.replace(/^([a-z_]+):/, (m, f: string) => `${feedById(f)?.name ?? f}:`)).join(" · ")}` : null].filter(Boolean).join(" ").slice(0, 500) || null;
      await withOrg(orgId, (tx) => tx`
        update public.ad_connections set sync_status = 'done', synced_at = now(), sync_note = ${note},
          error = ${soon}, updated_at = now()
        where org_id = ${orgId} and provider = ${provider}`);
      logger.log("Ad sync saved", { provider, feeds: saved, rows, notes: result.notes.length });
      return { feeds: saved, rows, notes: result.notes };
    } catch (err) {
      if (err instanceof AccessLost) { await lose(orgId, provider, err.message); return { lost: true }; }
      await withOrg(orgId, (tx) => tx`update public.ad_connections set sync_status = 'failed', sync_note = ${`The last update failed: ${safe(err)}`.slice(0, 500)}, updated_at = now() where org_id = ${orgId} and provider = ${provider}`).catch(() => undefined);
      throw err;
    }
  },
});

// Every morning (5:40am New York): refresh every connected platform for every brand.
export const dailyAdSync = schedules.task({
  id: "daily-ad-sync",
  cron: { pattern: "40 5 * * *", timezone: "America/New_York" },
  maxDuration: 300,
  run: async () => {
    const due = await withWorker((tx) => tx`select org_id, provider from public.ad_sync_due()`);
    const day = new Date().toISOString().slice(0, 10);
    for (const d of due) {
      const orgId = d.org_id as string, provider = d.provider as string;
      await syncAds.trigger({ orgId, provider }, { concurrencyKey: `${orgId}-${provider}`, idempotencyKey: `ad-sync-${orgId}-${provider}-${day}`, tags: [`org_${orgId}`] });
    }
    return { queued: due.length };
  },
});
