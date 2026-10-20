import { logger, task } from "@trigger.dev/sdk";
import { withOrg, type WorkerTx } from "../../lib/db/worker";
import { graphql } from "../../lib/shopify/api";
import { adminDraftUrl, draftOrderInput, pickVariant, type VariantRow } from "../../lib/shopify/shopify";
import { canMove, type SampleStatus } from "../../lib/creators/samples";

const safe = (err: unknown) => (err instanceof Error ? err.message : "Unknown error").replace(/\S+@\S+/g, "[address]").slice(0, 400);

// Creates a $0 draft order for one approved gifted sample in the brand's Shopify store. In "invoice" mode
// Shopify emails the creator a free checkout link and they type their own address into Shopify.
export const createShopifySampleOrder = task({
  id: "create-shopify-sample-order",
  maxDuration: 120,
  concurrency: { perKey: 1 },
  retry: { maxAttempts: 1 },
  run: async ({ requestId, orgId }: { requestId: string; orgId: string }, { ctx }) => {
    const job = await withOrg(orgId, async (tx) => {
      const [r] = await tx`select * from public.shopify_sample_orders where id = ${requestId} for update`;
      if (!r || r.status !== "pending") return null;
      const [s] = await tx`select id, creator_id, product_id, path, status, sku, quantity from public.sample_requests where id = ${r.sample_id}`;
      const [k] = await tx`select shop_domain, status from public.shopify_connections where org_id = ${orgId}`;
      const [creator] = await tx`select handle from public.brand_creators where id = ${s.creator_id}`;
      const [product] = await tx`select name from public.products where id = ${s.product_id}`;
      const [org] = await tx`select name from public.organizations where id = ${orgId}`;
      const [contact] = r.contact_id ? await tx`select value, retired_at from public.creator_contacts where id = ${r.contact_id}` : [null];
      const variants = (await tx`
        select variant_gid, sku, inventory_quantity, product_status from public.shopify_variants where meravo_product_id = ${s.product_id}`) as unknown as VariantRow[];
      const block = async (why: string) => {
        await tx`update public.shopify_sample_orders set status = 'blocked', error = ${why}, updated_at = now() where id = ${requestId}`;
        return { blocked: why };
      };
      if (s.path !== "gifted" || s.status !== "approved") return block("The sample must be gifted and approved.");
      if (k?.status !== "connected") return block("Shopify isn't connected.");
      if (r.mode === "invoice" && (!contact || contact.retired_at)) return block("That email address was removed.");
      const v = pickVariant(variants, s.sku);
      if (!v) return block(`No Shopify product is linked to "${product.name}". Refresh products and stock, or check the product names match.`);
      if (v.inventory_quantity !== null && v.inventory_quantity < s.quantity) {
        if (canMove(s.status as SampleStatus, "out_of_stock"))
          await tx`insert into public.sample_events (org_id, sample_id, status, note) values (${orgId}, ${s.id}, 'out_of_stock', 'Shopify shows no stock')`;
        return block(`Shopify shows ${Math.max(0, v.inventory_quantity)} in stock.`);
      }
      await tx`update public.shopify_sample_orders set status = 'running', run_id = ${ctx.run.id}, updated_at = now() where id = ${requestId}`;
      return { r, s, k, creator, product, org, contact, v };
    });
    if (!job) return { skipped: "already handled" };
    if ("blocked" in job) return job;

    try {
      const { shop } = await graphql<{ shop: { currencyCode: string } }>(orgId, `{ shop { currencyCode } }`);
      const input = draftOrderInput({
        variantGid: job.v.variant_gid, quantity: job.s.quantity, sampleId: job.s.id, email: job.r.mode === "invoice" ? job.contact!.value : null,
        currency: shop.currencyCode, handle: job.creator.handle,
      });
      const created = await graphql<{ draftOrderCreate: { draftOrder: { id: string } | null; userErrors: { message: string }[] } }>(orgId,
        `mutation($input: DraftOrderInput!) { draftOrderCreate(input: $input) { draftOrder { id } userErrors { message } } }`, { input });
      const draft = created.draftOrderCreate.draftOrder;
      if (!draft) throw new Error(`Shopify didn't create the draft: ${created.draftOrderCreate.userErrors[0]?.message ?? "unknown reason"}`);
      const admin = adminDraftUrl(job.k.shop_domain, draft.id);
      await withOrg(orgId, (tx) => tx`
        update public.shopify_sample_orders set status = 'draft_created', draft_gid = ${draft.id}, admin_url = ${admin}, updated_at = now() where id = ${requestId}`);

      if (job.r.mode === "invoice") {
        const sent = await graphql<{ draftOrderInvoiceSend: { userErrors: { message: string }[] } }>(orgId,
          `mutation($id: ID!, $email: EmailInput) { draftOrderInvoiceSend(id: $id, email: $email) { userErrors { message } } }`,
          { id: draft.id, email: {
            to: job.contact!.value,
            subject: `Your free ${job.product.name} from ${job.org.name}`.slice(0, 150),
            customMessage: `Hi @${job.creator.handle}! Here's your free ${job.product.name}. Just add your shipping address: there's nothing to pay.`,
          } });
        const err = sent.draftOrderInvoiceSend.userErrors[0]?.message;
        if (err) throw new Error(`Draft created, but Shopify didn't send the checkout email: ${err}. Open it in Shopify to finish.`);
        await withOrg(orgId, (tx) => tx`update public.shopify_sample_orders set status = 'invoice_sent', updated_at = now() where id = ${requestId}`);
      }
      logger.log("Shopify sample draft created", { mode: job.r.mode });
      return { draft: draft.id };
    } catch (err) {
      await withOrg(orgId, (tx) => tx`
        update public.shopify_sample_orders set status = case when draft_gid is null then 'failed' else status end, error = ${safe(err)}, updated_at = now()
        where id = ${requestId}`).catch(() => undefined);
      throw err;
    }
  },
});

/** Moves a sample along, adding "shipped" first when Shopify jumps straight to delivered. Skips moves that don't make sense. */
export async function applySampleStatus(tx: WorkerTx, orgId: string, sampleId: string, target: SampleStatus, note: string, tracking: string | null = null) {
  const [s] = await tx`select status from public.sample_requests where id = ${sampleId} for update`;
  if (!s || s.status === target) return false;
  let from = s.status as SampleStatus;
  if (target === "delivered" && !canMove(from, "delivered") && canMove(from, "shipped")) {
    await tx`insert into public.sample_events (org_id, sample_id, status, note, tracking_ref) values (${orgId}, ${sampleId}, 'shipped', ${note}, ${tracking})`;
    from = "shipped";
  }
  if (!canMove(from, target)) return false;
  await tx`insert into public.sample_events (org_id, sample_id, status, note, tracking_ref) values (${orgId}, ${sampleId}, ${target}, ${note}, ${tracking})`;
  return true;
}

type DraftCheck = { draftOrder: { status: string; order: { legacyResourceId: string; cancelledAt: string | null;
  fulfillments: { displayStatus: string | null; trackingInfo: { number: string | null }[] }[] } | null } | null };

// "Check Shopify" button: reads the draft and its order directly (backup for missed webhooks).
export const checkShopifySampleOrder = task({
  id: "check-shopify-sample-order",
  maxDuration: 60,
  concurrency: { perKey: 1 },
  retry: { maxAttempts: 1 },
  run: async ({ requestId, orgId }: { requestId: string; orgId: string }) => {
    const [r] = await withOrg(orgId, (tx) => tx`select sample_id, draft_gid from public.shopify_sample_orders where id = ${requestId}`);
    if (!r?.draft_gid) return { skipped: "no draft" };
    const data = await graphql<DraftCheck>(orgId,
      `query($id: ID!) { draftOrder(id: $id) { status order { legacyResourceId cancelledAt fulfillments { displayStatus trackingInfo { number } } } } }`, { id: r.draft_gid });
    const o = data.draftOrder?.order;
    if (!o) return { status: data.draftOrder?.status ?? "missing" };
    await withOrg(orgId, async (tx) => {
      await recordOrder(tx, orgId, r.sample_id, o.legacyResourceId);
      if (o.cancelledAt) { await applySampleStatus(tx, orgId, r.sample_id, "cancelled", "Cancelled in Shopify"); return; }
      for (const f of o.fulfillments) {
        const ds = (f.displayStatus ?? "").toUpperCase();
        const target: SampleStatus | null = ds === "DELIVERED" ? "delivered" : ds === "FAILURE" ? "lost" : ds === "ATTEMPTED_DELIVERY" ? "delayed" : ds ? "shipped" : null;
        if (target) await applySampleStatus(tx, orgId, r.sample_id, target, "From Shopify", f.trackingInfo[0]?.number?.slice(0, 100) ?? null);
      }
    });
    return { order: o.legacyResourceId };
  },
});

/** Records the real Shopify order against the sample (once). */
export async function recordOrder(tx: WorkerTx, orgId: string, sampleId: string, orderId: string) {
  const [s] = await tx`select status, path, external_order_id from public.sample_requests where id = ${sampleId} for update`;
  if (!s || s.path !== "gifted") return false;
  await tx`update public.shopify_sample_orders set status = 'ordered', order_id = ${orderId}, updated_at = now() where sample_id = ${sampleId} and status not in ('failed', 'blocked')`;
  if (s.external_order_id || s.status !== "approved") return false;
  await tx`insert into public.sample_events (org_id, sample_id, status, external_order_id, source_system, note)
           values (${orgId}, ${sampleId}, 'order_created', ${orderId}, 'shopify', 'Created in Shopify')`;
  return true;
}
