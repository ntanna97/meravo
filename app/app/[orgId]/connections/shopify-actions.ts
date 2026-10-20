"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { tasks } from "@trigger.dev/sdk";
import { createClient } from "@/lib/supabase/server";
import type { ActionResult } from "@/components/action-form";
import { authorizeUrl, normaliseShop, shopifyConfig } from "@/lib/shopify/shopify";
import { hashState, newState } from "@/lib/tiktok/state";
import type { syncShopify } from "@/src/trigger/shopify";

const SHOPIFY_STATE_COOKIE = "meravo_shopify_state";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Owner starts Shopify's official approval for their store. */
export async function connectShopify(orgId: string, _p: ActionResult, f: FormData): Promise<ActionResult> {
  if (!UUID.test(orgId)) return { error: "Unknown brand." };
  const cfg = shopifyConfig();
  if (!cfg || !process.env.TRIGGER_SECRET_KEY) return { error: "Shopify isn't switched on for Meravo yet (see the setup steps below)." };
  const shop = normaliseShop(String(f.get("shop") ?? ""));
  if (!shop) return { error: "Enter your store's address, like yourbrand.myshopify.com." };
  const state = newState();
  const supabase = await createClient();
  const { error } = await supabase.rpc("begin_shopify_connection", { p_org: orgId, p_shop: shop, p_state_hash: hashState(state) });
  if (error) return { error: error.code === "42501" ? "Only this brand's owner can connect Shopify." : error.code === "P0D01" ? "Switched off for the demo brand." : "Couldn't start. Please try again." };
  (await cookies()).set(SHOPIFY_STATE_COOKIE, state, { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 600 });
  redirect(authorizeUrl(shop, cfg.clientId, cfg.redirectUri, state));
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export async function disconnectShopify(orgId: string, _p: ActionResult, _f: FormData): Promise<ActionResult> {
  if (!UUID.test(orgId)) return { error: "Unknown brand." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("disconnect_shopify", { p_org: orgId });
  if (error) return { error: error.code === "42501" ? "Only this brand's owner can disconnect Shopify." : "Couldn't disconnect. Please try again." };
  redirect(`/app/${orgId}/connections?shopify=disconnected`);
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export async function refreshShopify(orgId: string, _p: ActionResult, _f: FormData): Promise<ActionResult> {
  if (!UUID.test(orgId)) return { error: "Unknown brand." };
  if (!process.env.TRIGGER_SECRET_KEY) return { error: "The kitchen isn't connected on this copy of the site." };
  const supabase = await createClient();
  const { data } = await supabase.from("shopify_connections").select("status").eq("org_id", orgId).maybeSingle();
  if (data?.status !== "connected") return { error: "Connect Shopify first." };
  try {
    await tasks.trigger<typeof syncShopify>("sync-shopify", { orgId }, { concurrencyKey: orgId, idempotencyKey: `shopify-sync-${orgId}-${Math.floor(Date.parse(new Date().toISOString()) / 60_000)}`, tags: [`org_${orgId}`] });
  } catch {
    return { error: "Couldn't hand this to the kitchen. Please try again." };
  }
  redirect(`/app/${orgId}/connections?shopify=syncing`);
}
