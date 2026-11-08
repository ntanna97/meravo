// Kitchen-only token handling for the ad platforms: swaps the one-time code for tokens, keeps them fresh
// (refreshing two minutes early under a per-brand-per-platform lock) and saves them in Vault through the
// worker-scoped functions. Tokens never leave the kitchen and are never logged.
import { withOrg, type WorkerTx } from "../db/worker";
import { needsRefresh, providerConfig, tokenSet, type ProviderConfig, type ProviderId, type TokenSet } from "./providers.ts";

/** A plain-English error that means "the platform took access away; ask the owner to connect again". */
export class AccessLost extends Error {}

export const cfgFor = (id: ProviderId): ProviderConfig => {
  const c = providerConfig(id);
  if (!c) throw new Error(`This connection isn't switched on in the kitchen (see docs/integrations/${id}.md).`);
  return c;
};

const lock = (tx: WorkerTx, orgId: string, id: ProviderId) =>
  tx`select pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(${orgId}::text || 'ads-' || ${id}, 0))`;

type Raw = { access_token?: string; refresh_token?: string; expires_in?: number; refresh_token_expires_in?: number; scope?: string; error?: string | { message?: string }; error_description?: string };

async function call(url: string, init: RequestInit): Promise<{ ok: boolean; status: number; json: Raw }> {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(20_000) });
  return { ok: res.ok, status: res.status, json: (await res.json().catch(() => ({}))) as Raw };
}
const FORM = { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" };

/** One token request to the platform (code exchange or refresh). */
async function tokenRequest(c: ProviderConfig, grant: { code: string } | { refresh: string }): Promise<Raw> {
  const isCode = "code" in grant;
  let r: Awaited<ReturnType<typeof call>>;
  if (c.id === "google" || c.id === "linkedin") {
    const body: Record<string, string> = isCode
      ? { grant_type: "authorization_code", code: grant.code, redirect_uri: c.redirectUri, client_id: c.clientId, client_secret: c.clientSecret }
      : { grant_type: "refresh_token", refresh_token: grant.refresh, client_id: c.clientId, client_secret: c.clientSecret };
    const url = c.id === "google" ? "https://oauth2.googleapis.com/token" : "https://www.linkedin.com/oauth/v2/accessToken";
    r = await call(url, { method: "POST", headers: FORM, body: new URLSearchParams(body).toString() });
  } else if (c.id === "reddit") {
    const body: Record<string, string> = isCode ? { grant_type: "authorization_code", code: grant.code, redirect_uri: c.redirectUri } : { grant_type: "refresh_token", refresh_token: grant.refresh };
    r = await call("https://www.reddit.com/api/v1/access_token", {
      method: "POST",
      headers: { ...FORM, Authorization: `Basic ${Buffer.from(`${c.clientId}:${c.clientSecret}`).toString("base64")}`, "User-Agent": "web:meravo:1.0" },
      body: new URLSearchParams(body).toString(),
    });
  } else {
    // Meta: code → short-lived token → long-lived (about 60 days). Meta has no refresh token.
    if (!isCode) throw new AccessLost("Meta approvals can't renew themselves. Approve Meta again.");
    const base = `https://graph.facebook.com/${c.versions.meta}/oauth/access_token`;
    const short = await call(`${base}?${new URLSearchParams({ client_id: c.clientId, client_secret: c.clientSecret, redirect_uri: c.redirectUri, code: grant.code })}`, { method: "GET" });
    if (!short.ok || !short.json.access_token) return short.json;
    r = await call(`${base}?${new URLSearchParams({ grant_type: "fb_exchange_token", client_id: c.clientId, client_secret: c.clientSecret, fb_exchange_token: short.json.access_token })}`, { method: "GET" });
  }
  if (!r.ok || !r.json.access_token) {
    const why = typeof r.json.error === "string" ? r.json.error : r.json.error?.message ?? "";
    if (!isCode && /invalid_grant|expired|revoked|invalid_token/i.test(`${why} ${r.json.error_description ?? ""}`)) throw new AccessLost("Access was removed or expired. Connect again.");
    throw new Error(`The platform refused the token request (${r.status}${why ? `: ${String(why).slice(0, 80)}` : ""}).`);
  }
  return r.json;
}

/** Swaps the stored one-time code for tokens and saves them in Vault. */
export async function exchangeCode(orgId: string, id: ProviderId, attemptId: string): Promise<TokenSet> {
  const c = cfgFor(id);
  const code = await withOrg(orgId, async (tx) => {
    const [r] = await tx`select private.ad_job_secret(${orgId}::uuid, ${id}, 'code') as v`;
    return r?.v as string | null;
  });
  if (!code) throw new Error("The approval expired. Connect again.");
  const t = tokenSet(await tokenRequest(c, { code }));
  if (id === "google" && !t.refresh_token) throw new Error("Google didn't give Meravo lasting access. Remove Meravo at myaccount.google.com/permissions, then connect again.");
  await withOrg(orgId, async (tx) => {
    await lock(tx, orgId, id);
    await tx`select private.save_ad_token(${orgId}::uuid, ${id}, ${attemptId}::uuid, ${JSON.stringify(t)})`;
    await tx`update public.ad_connections set token_expires_at = ${t.expires_at && id === "meta" ? new Date(t.expires_at) : null}, updated_at = now() where org_id = ${orgId} and provider = ${id}`;
  });
  return t;
}

/** A valid access token for this brand and platform (refreshes it when it's about to expire). */
export async function accessToken(orgId: string, id: ProviderId): Promise<string> {
  const c = cfgFor(id);
  return withOrg(orgId, async (tx) => {
    await lock(tx, orgId, id);
    const [conn] = await tx`select active_attempt from public.ad_connections where org_id = ${orgId} and provider = ${id}`;
    if (!conn?.active_attempt) throw new AccessLost("Not connected. Connect again.");
    const [r] = await tx`select private.ad_job_secret(${orgId}::uuid, ${id}, 'token') as v`;
    if (!r?.v) throw new AccessLost("No saved access. Connect again.");
    let t = JSON.parse(r.v as string) as TokenSet;
    if (needsRefresh(t)) {
      if (!t.refresh_token) throw new AccessLost(id === "meta" ? "The Meta approval ran out (they last about 60 days). Approve Meta again." : "Access expired. Connect again.");
      t = tokenSet(await tokenRequest(c, { refresh: t.refresh_token }), t);
      await tx`select private.save_ad_token(${orgId}::uuid, ${id}, ${conn.active_attempt}::uuid, ${JSON.stringify(t)})`;
    }
    return t.access_token;
  });
}

/** JSON request to a platform API with plain-English errors. 401/403 = access lost. */
export async function api<T>(url: string, init: RequestInit & { label: string }): Promise<T> {
  let last = "";
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch(url, { ...init, signal: AbortSignal.timeout(60_000) });
    const text = await res.text();
    let json: unknown = null;
    try { json = JSON.parse(text); } catch { /* some error pages are HTML */ }
    if (res.ok) return json as T;
    const msg = extractError(json) || res.statusText;
    if (res.status === 401) throw new AccessLost(`${init.label}: access was removed or expired. Connect again.`);
    if (res.status === 403) throw new Error(`${init.label}: permission denied (${msg.slice(0, 160)}). Check that the login can see this account and that Meravo's app is approved.`);
    last = `${init.label} error ${res.status}: ${msg.slice(0, 200)}`;
    // Rate limits and platform hiccups: wait and try again (5s, 20s).
    if (res.status === 429 || res.status >= 500) { await new Promise((r) => setTimeout(r, 5_000 * 4 ** attempt)); continue; }
    break;
  }
  throw new Error(last);
}

function extractError(json: unknown): string {
  if (!json || typeof json !== "object") return "";
  const j = json as Record<string, unknown>;
  const e = j.error as Record<string, unknown> | string | undefined;
  if (typeof e === "string") return e;
  if (Array.isArray(json)) return extractError(json[0]);
  if (e && typeof e === "object") {
    const details = (e.details as { errors?: { message?: string }[] }[] | undefined)?.[0]?.errors?.[0]?.message;
    return String(details ?? e.message ?? e.error_user_msg ?? "");
  }
  return String(j.message ?? "");
}
