import { logger, task } from "@trigger.dev/sdk";
import { withOrg } from "../../lib/db/worker";
import { exchangeCode, graphql } from "../../lib/shopify/api";
import { matchProduct, missingScopes, shopifyConfig } from "../../lib/shopify/shopify";

const safe = (err: unknown) => (err instanceof Error ? err.message : "Unknown error").slice(0, 300);

// Finishes a Shopify approval: swaps the code for a token, checks the permissions, reads the shop name,
// subscribes to the order/fulfillment webhooks, then syncs products and stock.
export const verifyShopify = task({
  id: "verify-shopify",
  maxDuration: 300,
  concurrency: { perKey: 1 },
  retry: { maxAttempts: 1 },
  run: async ({ orgId, attemptId, shop }: { orgId: string; attemptId: string; shop: string }) => {
    const fail = (msg: string) => withOrg(orgId, (tx) => tx`update public.shopify_connections set status = 'needs_attention', error = ${msg}, checked_at = now(), updated_at = now() where org_id = ${orgId}`).catch(() => undefined);
    try {
      const t = await exchangeCode(orgId, attemptId, shop);
      const missing = missingScopes(t.scope);
      const data = await graphql<{ shop: { name: string } }>(orgId, `{ shop { name } }`);
      // Webhooks: orders created (sample orders), fulfillments (shipping updates), cancellations, uninstall.
      const origin = shopifyConfig()!.origin;
      for (const topic of ["ORDERS_CREATE", "ORDERS_CANCELLED", "FULFILLMENTS_CREATE", "FULFILLMENTS_UPDATE", "APP_UNINSTALLED"]) {
        const r = await graphql<{ webhookSubscriptionCreate: { userErrors: { message: string }[] } }>(orgId,
          `mutation($topic: WebhookSubscriptionTopic!, $url: String!) { webhookSubscriptionCreate(topic: $topic, webhookSubscription: { uri: $url, format: JSON }) { userErrors { message } } }`,
          { topic, url: `${origin}/api/shopify/webhook` });
        const err = r.webhookSubscriptionCreate.userErrors[0]?.message;
        if (err && !/already been taken|already exists/i.test(err)) logger.warn("Webhook not created", { topic, err });
      }
      await withOrg(orgId, (tx) => tx`
        update public.shopify_connections set status = ${missing.length ? "needs_attention" : "connected"},
          error = ${missing.length ? `Missing permissions: ${missing.join(", ")}. Connect again and approve all of them.` : null},
          shop_name = ${data.shop.name.slice(0, 200)}, scopes = ${t.scope.slice(0, 500)}, checked_at = now(), updated_at = now()
        where org_id = ${orgId}`);
      if (!missing.length) await syncProducts(orgId);
      return { connected: !missing.length };
    } catch (err) {
      await fail(safe(err));
      throw err;
    }
  },
});

type ProductsPage = { products: { pageInfo: { hasNextPage: boolean; endCursor: string | null };
  nodes: { id: string; title: string; status: string; variants: { nodes: { id: string; title: string; sku: string | null; price: string; inventoryQuantity: number | null }[] } }[] } };

/** Reads every product and variant (SKU, price, stock) and links them to Meravo products by name. */
async function syncProducts(orgId: string) {
  const meravo = await withOrg(orgId, (tx) => tx`select id, name from public.products`) as unknown as { id: string; name: string }[];
  let cursor: string | null = null, count = 0;
  for (let page = 0; page < 40; page++) {
    const data: ProductsPage = await graphql<ProductsPage>(orgId,
      `query($cursor: String) { products(first: 50, after: $cursor) { pageInfo { hasNextPage endCursor }
        nodes { id title status variants(first: 50) { nodes { id title sku price inventoryQuantity } } } } }`, { cursor });
    await withOrg(orgId, async (tx) => {
      for (const p of data.products.nodes) {
        const link = matchProduct(p.title, meravo);
        for (const v of p.variants.nodes) {
          count++;
          await tx`
            insert into public.shopify_variants (org_id, variant_gid, product_gid, product_title, variant_title, sku, price, inventory_quantity, product_status, meravo_product_id, synced_at)
            values (${orgId}, ${v.id}, ${p.id}, ${p.title.slice(0, 300)}, ${v.title === "Default Title" ? null : v.title.slice(0, 300)}, ${v.sku ? v.sku.slice(0, 200) : null},
                    ${Number(v.price)}, ${v.inventoryQuantity}, ${p.status.toLowerCase().slice(0, 20)}, ${link}, now())
            on conflict (org_id, variant_gid) do update set product_title = excluded.product_title, variant_title = excluded.variant_title, sku = excluded.sku,
              price = excluded.price, inventory_quantity = excluded.inventory_quantity, product_status = excluded.product_status,
              meravo_product_id = coalesce(public.shopify_variants.meravo_product_id, excluded.meravo_product_id), synced_at = now()`;
        }
      }
    });
    if (!data.products.pageInfo.hasNextPage) break;
    cursor = data.products.pageInfo.endCursor;
  }
  await withOrg(orgId, (tx) => tx`update public.shopify_connections set synced_at = now(), updated_at = now() where org_id = ${orgId}`);
  logger.log("Shopify products synced", { variants: count });
  return count;
}

// "Refresh stock" button (and after connecting).
export const syncShopify = task({
  id: "sync-shopify",
  maxDuration: 600,
  concurrency: { perKey: 1 },
  retry: { maxAttempts: 2 },
  run: async ({ orgId }: { orgId: string }) => ({ variants: await syncProducts(orgId) }),
});
