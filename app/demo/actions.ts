"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export type DemoState = { error?: string };

// "Try the demo": signs the visitor in as a fresh anonymous user (no email, no password),
// adds them to the shared Demo Beauty Co. brand, and opens its Today page.
// AI, data collection and imports are switched off for that brand in the database.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export async function startDemo(_prev: DemoState, _f: FormData): Promise<DemoState> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    const { error } = await supabase.auth.signInAnonymously();
    if (error) {
      return {
        error: /disabled/i.test(error.message)
          ? "The demo isn't switched on yet. Please try again later."
          : error.status === 429 ? "Lots of people are trying the demo right now. Please wait a minute." : "We couldn't open the demo. Please try again.",
      };
    }
  }
  const { data: orgId, error } = await supabase.rpc("join_demo");
  if (error || !orgId) return { error: "The demo isn't set up yet. Please try again later." };
  redirect(`/app/${orgId}/today`);
}

export async function resetDemo(orgId: string): Promise<void> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("reset_demo");
  if (error) redirect(`/app/${orgId}/today?demo_reset=failed`);
  redirect(`/app/${orgId}/today?demo_reset=1`);
}
