import { NextResponse, type NextRequest } from "next/server";
import { cookies } from "next/headers";
import { tasks } from "@trigger.dev/sdk";
import { createClient } from "@/lib/supabase/server";
import { isProvider } from "@/lib/tiktok/model";
import { providerConfig } from "@/lib/tiktok/config";
import {
  hashState,
  validState,
  parseJourney,
  STATE_COOKIE,
  JOURNEY_COOKIE,
} from "@/lib/tiktok/state";
import type { verifyTikTok } from "@/src/trigger/verify-tiktok";

export async function GET(
  request: NextRequest,
  context: RouteContext<"/api/tiktok/[provider]/callback">,
) {
  const { provider } = await context.params;
  const jar = await cookies();
  const journey = parseJourney(jar.get(JOURNEY_COOKIE)?.value);
  const target = journey ? `/app/${journey.orgId}/connections` : "/app";
  const finish = (path: string) => {
    const response = NextResponse.redirect(new URL(path, request.url));
    response.headers.set("Cache-Control", "no-store");
    response.headers.set("Referrer-Policy", "no-referrer");
    response.cookies.delete(STATE_COOKIE);
    return response;
  };
  if (!isProvider(provider)) return finish("/app");
  const config = providerConfig(provider);
  if (!config || request.nextUrl.origin !== config.origin)
    return finish(`${target}?error=setup`);
  const state = request.nextUrl.searchParams.get("state");
  if (!validState(state, jar.get(STATE_COOKIE)?.value))
    return finish(`${target}?error=expired`);
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return finish("/login");
  const code =
    request.nextUrl.searchParams.get(
      provider === "shop" ? "code" : "auth_code",
    ) ?? request.nextUrl.searchParams.get("code");
  if (
    request.nextUrl.searchParams.has("error") ||
    !code ||
    code.length > 4096
  ) {
    const { data: cancelledOrg } = await supabase.rpc(
      "cancel_tiktok_connection",
      { p_provider: provider, p_state_hash: hashState(state!) },
    );
    return finish(
      `${cancelledOrg ? `/app/${cancelledOrg}/connections` : target}?error=cancelled`,
    );
  }
  const { data, error } = await supabase.rpc("complete_tiktok_connection", {
    p_provider: provider,
    p_state_hash: hashState(state!),
    p_code: code,
  });
  const attempt = data?.[0];
  if (error || !attempt) return finish(`${target}?error=expired`);
  const path = `/app/${attempt.org_id}/connections`;
  if (!process.env.TRIGGER_SECRET_KEY) return finish(`${path}?error=queue`);
  try {
    await tasks.trigger<typeof verifyTikTok>(
      "verify-tiktok",
      { orgId: attempt.org_id, provider, attemptId: attempt.attempt_id },
      {
        concurrencyKey: `${attempt.org_id}-${provider}`,
        idempotencyKey: `tiktok-${attempt.attempt_id}`,
        tags: [`org_${attempt.org_id}`],
      },
    );
  } catch {
    return finish(`${path}?error=queue`);
  }
  return finish(`${path}?notice=verifying`);
}
