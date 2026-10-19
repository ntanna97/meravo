"use server";

import { tasks } from "@trigger.dev/sdk";
import { createClient } from "@/lib/supabase/server";
import type { importProducts } from "@/src/trigger/import-products";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// The website only records-and-enqueues; the kitchen does the work.
export async function startImport(orgId: string, importId: string): Promise<{ error?: string }> {
  if (!UUID.test(orgId) || !UUID.test(importId)) return { error: "Unknown import." };

  // Read as the signed-in user: RLS proves they belong to this brand.
  const supabase = await createClient();
  const { data: imp } = await supabase
    .from("product_imports")
    .select("id, status")
    .eq("id", importId)
    .eq("org_id", orgId)
    .maybeSingle();
  if (!imp) return { error: "Import not found." };
  if (imp.status !== "pending") return {};

  if (!process.env.TRIGGER_SECRET_KEY) {
    return { error: "The kitchen isn't connected on this copy of the site (previews can't run imports). Use meravo.vercel.app." };
  }
  try {
    await tasks.trigger<typeof importProducts>(
      "import-products",
      { importId, orgId },
      { concurrencyKey: orgId, idempotencyKey: `import-${importId}`, tags: [`org_${orgId}`] },
    );
    return {};
  } catch {
    return { error: "Couldn't hand the import to the kitchen. Please try again." };
  }
}
