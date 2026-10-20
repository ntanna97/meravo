import postgres from "postgres";

/**
 * The kitchen's one-brand-only pantry key (CLAUDE.md security rule #1).
 *
 * Logs in as `meravo_worker`: no master powers, Row-Level Security always applies.
 * Every query must run inside withOrg(orgId, ...), which declares the brand for that
 * transaction. Without a declared brand, the worker sees nothing.
 *
 * Use from Trigger.dev tasks only. The website uses signed-in user sessions instead.
 * (The only website use is the read-only self-check on /status.)
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

let client: postgres.Sql | null = null;

function getClient(): postgres.Sql {
  const url = process.env.WORKER_DATABASE_URL;
  if (!url) throw new Error("WORKER_DATABASE_URL is not set");
  client ??= postgres(url, {
    prepare: false, // required by the transaction-mode pooler
    max: 3,
    idle_timeout: 20,
    connect_timeout: 10,
    ssl: "require",
  });
  return client;
}

export type WorkerTx = postgres.TransactionSql;

/** Run `fn` inside one transaction that can only see and change `orgId`'s data. */
export async function withOrg<T>(orgId: string, fn: (tx: WorkerTx) => Promise<T>): Promise<T> {
  if (!UUID.test(orgId)) throw new Error("withOrg: orgId must be a brand id (UUID)");
  const result = await getClient().begin(async (tx) => {
    await tx`select set_config('app.org_id', ${orgId}, true)`;
    const [check] = await tx`select private.worker_org() = ${orgId}::uuid as ok, current_user as role`;
    if (!check?.ok || check.role !== "meravo_worker") {
      throw new Error("withOrg: brand scope did not apply; refusing to continue");
    }
    return fn(tx);
  });
  return result as T;
}

/**
 * For webhook lookups only: no brand declared, so every table is invisible. Use it solely to call the
 * narrow security-definer lookups (e.g. email_send_by_reply_token) that say which brand an event belongs to,
 * then continue inside withOrg(thatBrand, ...).
 */
export async function withWorker<T>(fn: (tx: WorkerTx) => Promise<T>): Promise<T> {
  const result = await getClient().begin(async (tx) => {
    await tx`select set_config('app.org_id', '', true)`;
    return fn(tx);
  });
  return result as T;
}

/** Read-only health check: proves the key works AND that it can't see anything unscoped. */
export async function workerSelfCheck() {
  const rows = await getClient().begin(async (tx) => {
    await tx`select set_config('app.org_id', '', true)`;
    return tx`
      select current_user as role,
             (select rolbypassrls from pg_roles where rolname = current_user) as bypass,
             (select count(*)::int from public.organizations) as visible_brands`;
  });
  const r = rows[0] as unknown as { role: string; bypass: boolean; visible_brands: number };
  return {
    ok: r.role === "meravo_worker" && r.bypass === false && r.visible_brands === 0,
    ...r,
  };
}

/** Turn a connection error into a plain-English reason, without leaking secrets. */
export function describeWorkerError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  const code = (err as { code?: string })?.code;
  // Safe to log: error code + message never contain the password.
  console.error("[worker-db]", code ?? "no-code", msg.replace(/postgres:\/\/[^\s]+/g, "[url]"));
  if (/not set/.test(msg)) return "Not connected yet (no key).";
  if (/ENOTFOUND|getaddrinfo/i.test(msg)) return "Wrong pantry address.";
  if (/tenant or user not found/i.test(msg)) return "Wrong pantry front desk (region).";
  if (/password authentication|SASL|auth/i.test(msg)) return "Key was rejected.";
  if (/timeout|ETIMEDOUT/i.test(msg)) return "Pantry didn't answer in time.";
  return "Could not be reached.";
}
