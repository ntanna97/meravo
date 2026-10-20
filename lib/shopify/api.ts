// Kitchen-only Shopify client: exchanges the one-time code, keeps the expiring token fresh (refreshing ~2
// minutes early, under a per-brand lock), and calls the Admin GraphQL API. Tokens never leave the kitchen.
import { withOrg, type WorkerTx } from "../db/worker";
import { needsRefresh, shopifyConfig, tokenSet, type TokenSet } from "./shopify";

const cfg = () => {
  const c = shopifyConfig();
  if (!c) throw new Error("Shopify isn't set up in the kitchen (SHOPIFY_CLIENT_ID / SECRET / APP_ORIGIN / SHOPIFY_CONNECTIONS_ENABLED).");
  return c;
};

async function tokenRequest(shop: string, body: Record<string, string>) {
  const res = await fetch(`https://${shop}/admin/oauth/access_token`, {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams(body).toString(), signal: AbortSignal.timeout(20_000),
  });
  const json = (await res.json().catch(() => ({}))) as { access_token?: string; scope?: string; expires_in?: number; refresh_token?: string };
  if (!res.ok || !json.access_token) throw new Error(`Shopify refused the token request (${res.status})`);
  return tokenSet(json as { access_token: string });
}

export const lock = (tx: WorkerTx, orgId: string) => tx`select pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(${orgId}::text || 'shopify', 0))`;

/** Exchanges the stored one-time code for an expiring offline token and saves it in Vault. */
export async function exchangeCode(orgId: string, attemptId: string, shop: string): Promise<TokenSet> {
  const c = cfg();
  const code = await withOrg(orgId, async (tx) => {
    const [r] = await tx`select private.shopify_job_secret(${orgId}::uuid, 'code') as v`;
    return r?.v as string | null;
  });
  if (!code) throw new Error("The approval expired. Connect Shopify again.");
  const t = await tokenRequest(shop, { client_id: c.clientId, client_secret: c.clientSecret, code, expiring: "1" });
  await withOrg(orgId, async (tx) => {
    await lock(tx, orgId);
    await tx`select private.save_shopify_token(${orgId}::uuid, ${attemptId}::uuid, ${JSON.stringify(t)})`;
  });
  return t;
}

/** A valid access token for this brand's shop (refreshes it when it's about to expire). */
export async function accessToken(orgId: string): Promise<{ token: string; shop: string }> {
  const c = cfg();
  return withOrg(orgId, async (tx) => {
    await lock(tx, orgId);
    const [conn] = await tx`select shop_domain, active_attempt, status from public.shopify_connections where org_id = ${orgId}`;
    if (!conn?.shop_domain || !conn.active_attempt) throw new Error("Shopify isn't connected for this brand.");
    const [r] = await tx`select private.shopify_job_secret(${orgId}::uuid, 'token') as v`;
    if (!r?.v) throw new Error("No Shopify token saved. Connect Shopify again.");
    let t = JSON.parse(r.v as string) as TokenSet;
    if (needsRefresh(t)) {
      if (!t.refresh_token) throw new Error("The Shopify token expired. Connect Shopify again.");
      t = await tokenRequest(conn.shop_domain, { client_id: c.clientId, client_secret: c.clientSecret, grant_type: "refresh_token", refresh_token: t.refresh_token });
      await tx`select private.save_shopify_token(${orgId}::uuid, ${conn.active_attempt}::uuid, ${JSON.stringify(t)})`;
    }
    return { token: t.access_token, shop: conn.shop_domain as string };
  });
}

/** One Admin GraphQL call. Throws a plain-English error on HTTP or GraphQL errors. */
export async function graphql<T>(orgId: string, query: string, variables: Record<string, unknown> = {}): Promise<T> {
  const c = cfg();
  const { token, shop } = await accessToken(orgId);
  const res = await fetch(`https://${shop}/admin/api/${c.apiVersion}/graphql.json`, {
    method: "POST", headers: { "Content-Type": "application/json", "X-Shopify-Access-Token": token },
    body: JSON.stringify({ query, variables }), signal: AbortSignal.timeout(30_000),
  });
  const json = (await res.json().catch(() => ({}))) as { data?: T; errors?: { message: string }[] };
  if (res.status === 401 || res.status === 403) throw new Error("Shopify said no access. The app may have been uninstalled or a permission removed.");
  if (!res.ok || json.errors?.length) throw new Error(`Shopify error: ${json.errors?.[0]?.message ?? res.status}`);
  return json.data as T;
}
