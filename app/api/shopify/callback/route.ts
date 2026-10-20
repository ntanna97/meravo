import { NextResponse, type NextRequest } from "next/server";
import { cookies } from "next/headers";
import { tasks } from "@trigger.dev/sdk";
import { createClient } from "@/lib/supabase/server";
import { SHOP_RE, shopifyConfig, verifyCallback } from "@/lib/shopify/shopify";
import { hashState, validState } from "@/lib/tiktok/state";
import type { verifyShopify } from "@/src/trigger/shopify";

const STATE_COOKIE = "meravo_shopify_state";

// Shopify sends the owner back here after they approve. Verify everything, record the one-time code
// (in Vault, via an owner-only function) and hand the token exchange to the kitchen.
export async function GET(request: NextRequest) {
  const jar = await cookies();
  const finish = (path: string) => {
    const r = NextResponse.redirect(new URL(path, request.url));
    r.headers.set("Cache-Control", "no-store");
    r.headers.set("Referrer-Policy", "no-referrer");
    r.cookies.delete(STATE_COOKIE);
    return r;
  };
  const cfg = shopifyConfig();
  const q = request.nextUrl.searchParams;
  const shop = q.get("shop") ?? "";
  const state = q.get("state");
  const code = q.get("code");
  if (!cfg || request.nextUrl.origin !== cfg.origin) return finish("/app?shopify=setup");
  if (!verifyCallback(q, cfg.clientSecret) || !SHOP_RE.test(shop)) return finish("/app?shopify=invalid");
  if (!validState(state, jar.get(STATE_COOKIE)?.value)) return finish("/app?shopify=expired");
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return finish("/login");
  if (!code || code.length > 512) return finish("/app?shopify=cancelled");
  const { data, error } = await supabase.rpc("complete_shopify_connection", { p_state_hash: hashState(state!), p_shop: shop, p_code: code });
  const attempt = data?.[0];
  if (error || !attempt) return finish("/app?shopify=expired");
  const path = `/app/${attempt.org_id}/connections`;
  if (!process.env.TRIGGER_SECRET_KEY) return finish(`${path}?shopify=queue`);
  try {
    await tasks.trigger<typeof verifyShopify>("verify-shopify", { orgId: attempt.org_id, attemptId: attempt.attempt_id, shop },
      { concurrencyKey: `${attempt.org_id}-shopify`, idempotencyKey: `shopify-${attempt.attempt_id}`, tags: [`org_${attempt.org_id}`] });
  } catch {
    return finish(`${path}?shopify=queue`);
  }
  return finish(`${path}?shopify=verifying`);
}
