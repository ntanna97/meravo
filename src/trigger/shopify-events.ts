import { logger, task } from "@trigger.dev/sdk";
import { withOrg, withWorker } from "../../lib/db/worker";

// Handles verified Shopify webhooks. Step 38: uninstall / shop erasure (forget the connection).
// Step 39 adds sample orders and shipping updates.
export const shopifyEvent = task({
  id: "shopify-event",
  maxDuration: 60,
  retry: { maxAttempts: 3 },
  run: async ({ topic, shop }: { topic: string; shop: string; payload: Record<string, unknown> }) => {
    const [hit] = await withWorker((sql) => sql`select public.shopify_org_by_shop(${shop}) as org_id`);
    const orgId = hit?.org_id as string | null;
    if (!orgId) return { ignored: "unknown shop" };
    if (topic === "app/uninstalled" || topic === "shop/redact") {
      await withOrg(orgId, async (tx) => {
        await tx`select private.shopify_forget(${orgId}::uuid)`;
      });
      logger.log("Shopify connection removed", { topic });
      return { disconnected: true };
    }
    return { ignored: topic };
  },
});
