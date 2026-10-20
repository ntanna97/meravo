"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { tasks } from "@trigger.dev/sdk";
import { createClient } from "@/lib/supabase/server";
import {
  availableProviders,
  authorizationUrl,
  providerConfig,
} from "@/lib/tiktok/config";
import {
  hashState,
  newState,
  parseJourney,
  STATE_COOKIE,
  JOURNEY_COOKIE,
} from "@/lib/tiktok/state";
import {
  isProvider,
  nextProvider,
  UUID,
  type Connection,
  type Provider,
} from "@/lib/tiktok/model";
import type { verifyTikTok } from "@/src/trigger/verify-tiktok";
import type { ActionResult } from "@/components/action-form";

async function owner(orgId: string) {
  if (!UUID.test(orgId)) throw new Error("Unknown brand");
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/login");
  const { data, error } = await supabase
    .from("memberships")
    .select("role")
    .eq("org_id", orgId)
    .eq("user_id", auth.user.id)
    .maybeSingle();
  if (error || data?.role !== "owner")
    throw new Error("Only this brand’s owner can manage connections.");
  return supabase;
}
const cookieOptions = {
  httpOnly: true,
  secure: true,
  sameSite: "lax" as const,
  path: "/",
  maxAge: 600,
};
async function begin(
  orgId: string,
  provider: Provider,
  attempted?: Provider[],
) {
  const supabase = await owner(orgId);
  const config = providerConfig(provider);
  if (!config || !process.env.TRIGGER_SECRET_KEY)
    return {
      error:
        "Meravo’s TikTok setup is not available on this copy of the site yet. Your brand can keep using its existing tools.",
    };
  const origin = (await headers()).get("origin");
  if (origin !== config.origin)
    return { error: "Please start this connection from the live Meravo site." };
  const state = newState();
  const { error } = await supabase.rpc("begin_tiktok_connection", {
    p_org: orgId,
    p_provider: provider,
    p_state_hash: hashState(state),
  });
  if (error)
    return { error: "We couldn’t start TikTok approval. Please try again." };
  const jar = await cookies();
  jar.set(STATE_COOKIE, state, cookieOptions);
  if (attempted)
    jar.set(
      JOURNEY_COOKIE,
      JSON.stringify({
        orgId,
        attempted: [...attempted, provider],
        expires: Date.now() + 30 * 60_000,
      }),
      { ...cookieOptions, maxAge: 1800 },
    );
  else
    jar.set(
      JOURNEY_COOKIE,
      JSON.stringify({
        orgId,
        attempted: ["shop", "ads", "organic"],
        expires: Date.now() + 30 * 60_000,
      }),
      { ...cookieOptions, maxAge: 1800 },
    );
  redirect(authorizationUrl(provider, state));
}
export async function connectAll(orgId: string): Promise<ActionResult> {
  const supabase = await owner(orgId);
  const { data, error } = await supabase
    .from("tiktok_connections")
    .select("capability,status")
    .eq("org_id", orgId);
  if (error)
    return {
      error:
        "Your connections couldn’t be loaded. Please refresh and try again.",
    };
  const provider = nextProvider(data as Connection[], availableProviders(), []);
  if (!provider)
    return {
      error:
        "All available connections are complete, or Meravo’s TikTok apps still need setup.",
    };
  return begin(orgId, provider, []);
}
export async function connectOne(
  orgId: string,
  provider: Provider,
): Promise<ActionResult> {
  if (!isProvider(provider)) return { error: "Unknown connection." };
  return begin(orgId, provider);
}
export async function continueConnections(
  orgId: string,
): Promise<ActionResult> {
  const supabase = await owner(orgId);
  const jar = await cookies();
  const journey = parseJourney(jar.get(JOURNEY_COOKIE)?.value);
  if (!journey || journey.orgId !== orgId)
    return {
      error: "Your setup session ended. Choose Connect TikTok to continue.",
    };
  const { data, error } = await supabase
    .from("tiktok_connections")
    .select("capability,status")
    .eq("org_id", orgId);
  if (error)
    return { error: "We couldn’t load the next step. Please refresh." };
  if (data.some((c) => c.status === "checking"))
    return {
      error: "TikTok access is still being checked. Please wait a moment.",
    };
  const provider = nextProvider(
    data as Connection[],
    availableProviders(),
    journey.attempted,
  );
  if (!provider) {
    jar.delete(JOURNEY_COOKIE);
    redirect(`/app/${orgId}/connections?notice=finished`);
  }
  return begin(orgId, provider, journey.attempted);
}
export async function checkAccess(
  orgId: string,
  provider: Provider,
): Promise<ActionResult> {
  if (!isProvider(provider)) return { error: "Unknown connection." };
  const supabase = await owner(orgId);
  if (!process.env.TRIGGER_SECRET_KEY || !providerConfig(provider))
    return {
      error: "TikTok verification is not available on this copy of the site.",
    };
  const { data: attemptId, error } = await supabase.rpc(
    "request_tiktok_check",
    { p_org: orgId, p_provider: provider },
  );
  if (error || !attemptId)
    return {
      error:
        "Please wait 30 seconds after your last check, then try again. If access was removed, reconnect first.",
    };
  try {
    await tasks.trigger<typeof verifyTikTok>(
      "verify-tiktok",
      { orgId, provider, attemptId },
      { concurrencyKey: `${orgId}-${provider}`, tags: [`org_${orgId}`] },
    );
  } catch {
    return { error: "We couldn’t start the check. Please try again shortly." };
  }
  revalidatePath(`/app/${orgId}/connections`);
  redirect(`/app/${orgId}/connections?notice=verifying`);
}
export async function disconnect(
  orgId: string,
  provider: Provider,
  _previous: ActionResult,
  form: FormData,
): Promise<ActionResult> {
  void _previous;
  if (!isProvider(provider)) return { error: "Unknown connection." };
  if (form.get("confirm") !== "yes")
    return { error: "Confirm you want to remove this connection." };
  const supabase = await owner(orgId);
  const { error } = await supabase.rpc("disconnect_tiktok_connection", {
    p_org: orgId,
    p_provider: provider,
  });
  if (error) return { error: "We couldn’t remove access. Please try again." };
  (await cookies()).delete(JOURNEY_COOKIE);
  revalidatePath(`/app/${orgId}/connections`);
  redirect(`/app/${orgId}/connections?notice=disconnected`);
}
