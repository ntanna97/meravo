import { logger, task } from "@trigger.dev/sdk";
import { withOrg, withWorker } from "../../lib/db/worker";
import { fulfillmentStatus, sampleIdFromOrder } from "../../lib/shopify/shopify";
import { applySampleStatus, recordOrder } from "./shopify-orders";

type Payload = { topic: string; shop: string; payload: Record<string, unknown> };
const str = (v: unknown) => (typeof v === "string" || typeof v === "number" ? String(v) : null);

// Handles verified Shopify webhooks (the route only passes order/fulfillment ids, statuses, tags and tracking).
export const shopifyEvent = task({
  id: "shopify-event",
  maxDuration: 60,
  retry: { maxAttempts: 3 },
  run: async ({ topic, shop, payload }: Payload) => {
    const [hit] = await withWorker((sql) => sql`select public.shopify_org_by_shop(${shop}) as org_id`);
    const orgId = hit?.org_id as string | null;
    if (!orgId) return { ignored: "unknown shop" };

    if (topic === "app/uninstalled" || topic === "shop/redact") {
      await withOrg(orgId, (tx) => tx`select private.shopify_forget(${orgId}::uuid)`);
      logger.log("Shopify connection removed", { topic });
      return { disconnected: true };
    }

    if (topic === "orders/create") {
      const sampleId = sampleIdFromOrder({ tags: str(payload.tags), note_attributes: payload.note_attributes as { name?: string; value?: string }[] | null });
      const orderId = str(payload.id);
      if (!sampleId || !orderId || !/^[0-9]{1,25}$/.test(orderId)) return { ignored: "not a Meravo sample order" };
      const done = await withOrg(orgId, (tx) => recordOrder(tx, orgId, sampleId, orderId));
      return { recorded: done };
    }

    // Everything else is about an existing sample order, found by its Shopify order id.
    const orderId = topic === "orders/cancelled" ? str(payload.id) : str(payload.order_id);
    if (!orderId) return { ignored: "no order id" };
    return withOrg(orgId, async (tx) => {
      const [s] = await tx`select id from public.sample_requests where source_system = 'shopify' and external_order_id = ${orderId}`;
      if (!s) return { ignored: "not a Meravo sample order" };
      if (topic === "orders/cancelled") return { moved: await applySampleStatus(tx, orgId, s.id, "cancelled", "Cancelled in Shopify") };
      const target = fulfillmentStatus(topic, { status: str(payload.status), shipment_status: str(payload.shipment_status) });
      if (!target) return { ignored: "no change" };
      const tracking = str(payload.tracking_number)?.slice(0, 100) ?? null;
      return { moved: await applySampleStatus(tx, orgId, s.id, target, "From Shopify", tracking) };
    });
  },
});
