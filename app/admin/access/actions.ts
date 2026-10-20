"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// The database checks that the caller is a Meravo admin; this only passes the decision along.
export async function decideAccount(userId: string, approve: boolean): Promise<void> {
  if (!UUID.test(userId)) return;
  const supabase = await createClient();
  await supabase.rpc("decide_account", { p_user: userId, p_approve: approve });
  revalidatePath("/admin/access");
}
