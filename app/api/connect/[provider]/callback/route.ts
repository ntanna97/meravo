import { NextResponse, type NextRequest } from "next/server";
import { cookies } from "next/headers";
import { tasks } from "@trigger.dev/sdk";
import { createClient } from "@/lib/supabase/server";
import { isProviderId, providerConfig, RETURN_COOKIE, STATE_COOKIE } from "@/lib/connect/providers";
import { hashState, validState } from "@/lib/tiktok/state";
import type { verifyAdConnection } from "@/src/trigger/ad-connections";

// Google / Meta / LinkedIn / Reddit send the owner back here after they approve. Check the state, record
// the one-time code (in Vault, via an owner-only function) and hand the token exchange to the kitchen.
// This route only verifies, records and enqueues (CLAUDE.md: no heavy work in API routes).
export async function GET(request: NextRequest, context: RouteContext<"/api/connect/[provider]/callback">) {
  const { provider } = await context.params;
  const jar = await cookies();
  const finish = (path: string) => {
    const r = NextResponse.redirect(new URL(path, request.url));
    r.headers.set("Cache-Control", "no-store");
    r.headers.set("Referrer-Policy", "no-referrer");
    if (isProviderId(provider)) r.cookies.delete(STATE_COOKIE(provider));
    r.cookies.delete(RETURN_COOKIE);
    return r;
  };
  if (!isProviderId(provider)) return finish("/app");
  const cfg = providerConfig(provider);
  const q = request.nextUrl.searchParams;
  const state = q.get("state");
  const code = q.get("code");
  // Where to send the owner if something goes wrong before we know the brand (set when they clicked Connect).
  const ret = jar.get(RETURN_COOKIE)?.value ?? "";
  const back = /^\/app\/[0-9a-f-]{36}\/connections$/.test(ret) ? ret : "/app";
  if (!cfg || request.nextUrl.origin !== cfg.origin) return finish(`${back}?connect=setup&p=${provider}`);
  if (!validState(state, jar.get(STATE_COOKIE(provider))?.value)) return finish(`${back}?connect=expired&p=${provider}`);
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return finish("/login");
  // The owner pressed "Cancel" on the platform's page (or the platform returned an error).
  if (q.get("error") || !code || code.length > 2048) return finish(`${back}?connect=cancelled&p=${provider}`);
  const { data, error } = await supabase.rpc("complete_ad_connection", { p_state_hash: hashState(state!), p_provider: provider, p_code: code });
  const attempt = data?.[0];
  if (error || !attempt) return finish(`${back}?connect=expired&p=${provider}`);
  const path = `/app/${attempt.org_id}/connections`;
  if (!process.env.TRIGGER_SECRET_KEY) return finish(`${path}?connect=queue&p=${provider}`);
  try {
    await tasks.trigger<typeof verifyAdConnection>("verify-ad-connection", { orgId: attempt.org_id, provider, attemptId: attempt.attempt_id },
      { concurrencyKey: `${attempt.org_id}-${provider}`, idempotencyKey: `ad-connect-${attempt.attempt_id}`, tags: [`org_${attempt.org_id}`] });
  } catch {
    return finish(`${path}?connect=queue&p=${provider}`);
  }
  return finish(`${path}?connect=verifying&p=${provider}#${provider}`);
}
