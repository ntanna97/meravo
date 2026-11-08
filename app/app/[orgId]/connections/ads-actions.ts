"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { tasks } from "@trigger.dev/sdk";
import { createClient } from "@/lib/supabase/server";
import type { ActionResult } from "@/components/action-form";
import { authorizeUrl, isProviderId, parseSelection, PROVIDERS, providerConfig, RETURN_COOKIE, STATE_COOKIE, type Account } from "@/lib/connect/providers";
import { hashState, newState } from "@/lib/tiktok/state";
import type { syncAds } from "@/src/trigger/ad-connections";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ownerOnly = (code?: string) => (code === "42501" ? "Only this brand's owner can do that." : code === "P0D01" ? "Switched off for the demo brand." : "Couldn't do that. Please try again.");

/** Owner starts the platform's official approval. */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export async function connectAd(orgId: string, provider: string, _p: ActionResult, _f: FormData): Promise<ActionResult> {
  if (!UUID.test(orgId) || !isProviderId(provider)) return { error: "Unknown brand or platform." };
  const cfg = providerConfig(provider);
  if (!cfg || !process.env.TRIGGER_SECRET_KEY) return { error: `${PROVIDERS[provider].name} isn't switched on for Meravo yet.` };
  const state = newState();
  const supabase = await createClient();
  const { error } = await supabase.rpc("begin_ad_connection", { p_org: orgId, p_provider: provider, p_state_hash: hashState(state) });
  if (error) return { error: ownerOnly(error.code) };
  const jar = await cookies();
  jar.set(STATE_COOKIE(provider), state, { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 600 });
  jar.set(RETURN_COOKIE, `/app/${orgId}/connections`, { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 600 });
  redirect(authorizeUrl(cfg, state));
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export async function disconnectAd(orgId: string, provider: string, _p: ActionResult, _f: FormData): Promise<ActionResult> {
  if (!UUID.test(orgId) || !isProviderId(provider)) return { error: "Unknown brand or platform." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("disconnect_ad_connection", { p_org: orgId, p_provider: provider });
  if (error) return { error: ownerOnly(error.code) };
  redirect(`/app/${orgId}/connections?connect=disconnected&p=${provider}#${provider}`);
}

/** Owner picks which ad account / Analytics property to pull, then the first update runs. */
export async function chooseAccounts(orgId: string, provider: string, _p: ActionResult, f: FormData): Promise<ActionResult> {
  if (!UUID.test(orgId) || !isProviderId(provider)) return { error: "Unknown brand or platform." };
  const supabase = await createClient();
  const { data } = await supabase.from("ad_connections").select("accounts").eq("org_id", orgId).eq("provider", provider).maybeSingle();
  const accounts = (data?.accounts ?? []) as Account[];
  const picked = parseSelection(accounts, PROVIDERS[provider].kinds.map((k) => String(f.get(k.kind) ?? "")));
  if (!picked) return { error: "Pick from the list." };
  const { error } = await supabase.rpc("choose_ad_accounts", { p_org: orgId, p_provider: provider, p_selected: picked });
  if (error) return { error: ownerOnly(error.code) };
  if (picked.length) await queueSync(orgId, provider);
  redirect(`/app/${orgId}/connections?connect=syncing&p=${provider}#${provider}`);
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export async function syncNow(orgId: string, provider: string, _p: ActionResult, _f: FormData): Promise<ActionResult> {
  if (!UUID.test(orgId) || !isProviderId(provider)) return { error: "Unknown brand or platform." };
  const supabase = await createClient();
  const [{ data: conn }, { data: auth }] = await Promise.all([
    supabase.from("ad_connections").select("status, selected").eq("org_id", orgId).eq("provider", provider).maybeSingle(),
    supabase.auth.getUser(),
  ]);
  const { data: m } = await supabase.from("memberships").select("role").eq("org_id", orgId).eq("user_id", auth.user?.id ?? "").maybeSingle();
  if (m?.role !== "owner") return { error: "Only this brand's owner can do that." };
  if (conn?.status !== "connected" || !conn.selected?.length) return { error: "Connect and choose an account first." };
  const err = await queueSync(orgId, provider);
  if (err) return { error: err };
  redirect(`/app/${orgId}/connections?connect=syncing&p=${provider}#${provider}`);
}

async function queueSync(orgId: string, provider: string): Promise<string | null> {
  if (!process.env.TRIGGER_SECRET_KEY) return "The kitchen isn't connected on this copy of the site.";
  try {
    // One manual update per platform per 10 minutes.
    await tasks.trigger<typeof syncAds>("sync-ads", { orgId, provider }, { concurrencyKey: `${orgId}-${provider}`, idempotencyKey: `ad-sync-now-${orgId}-${provider}-${Math.floor(Date.now() / 600_000)}`, tags: [`org_${orgId}`] });
    return null;
  } catch {
    return "Couldn't hand this to the kitchen. Please try again.";
  }
}
