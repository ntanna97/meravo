import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { authorizeUrl, matchProduct, missingScopes, needsRefresh, normaliseShop, shopifyConfig, tokenSet, verifyCallback, verifyWebhook } from "../../lib/shopify/shopify.ts";

assert.equal(normaliseShop("DewCo"), "dewco.myshopify.com");
assert.equal(normaliseShop("https://dewco.myshopify.com/admin"), "dewco.myshopify.com");
assert.equal(normaliseShop("https://admin.shopify.com/store/dew-co/products"), "dew-co.myshopify.com");
assert.equal(normaliseShop("dewco.myshopify.com.evil.com"), null);
assert.equal(normaliseShop("evil.com"), null);

assert.equal(shopifyConfig({}), null);
assert.equal(shopifyConfig({ SHOPIFY_CLIENT_ID: "a", SHOPIFY_CLIENT_SECRET: "b", APP_ORIGIN: "https://meravo.vercel.app" }), null); // not switched on
const cfg = shopifyConfig({ SHOPIFY_CLIENT_ID: "a", SHOPIFY_CLIENT_SECRET: "b", APP_ORIGIN: "https://meravo.vercel.app", SHOPIFY_CONNECTIONS_ENABLED: "true" })!;
assert.equal(cfg.redirectUri, "https://meravo.vercel.app/api/shopify/callback");
const url = new URL(authorizeUrl("dewco.myshopify.com", "a", cfg.redirectUri, "st"));
assert.equal(url.host, "dewco.myshopify.com");
assert.equal(url.searchParams.get("scope"), "read_products,read_inventory,write_draft_orders,read_orders,read_fulfillments");

// Callback HMAC (Shopify docs: sorted params without hmac, hex).
const p = new URLSearchParams({ code: "0907a61c0c8d55e99db179b68161bc00", shop: "dewco.myshopify.com", state: "abc", timestamp: "1337178173" });
const msg = "code=0907a61c0c8d55e99db179b68161bc00&shop=dewco.myshopify.com&state=abc&timestamp=1337178173";
p.set("hmac", createHmac("sha256", "secret").update(msg).digest("hex"));
assert.ok(verifyCallback(p, "secret"));
p.set("shop", "evil.myshopify.com");
assert.ok(!verifyCallback(p, "secret"));

const body = '{"id":1}';
assert.ok(verifyWebhook(body, createHmac("sha256", "s").update(body).digest("base64"), "s"));
assert.ok(!verifyWebhook(body + " ", createHmac("sha256", "s").update(body).digest("base64"), "s"));

assert.deepEqual(missingScopes("read_products,read_inventory,write_draft_orders,read_orders,read_fulfillments"), []);
assert.deepEqual(missingScopes("write_products,read_inventory,write_draft_orders"), ["read_orders", "read_fulfillments"]);

const products = [{ id: "1", name: "Dew Drop Serum" }, { id: "2", name: "Lip Dew" }];
assert.equal(matchProduct("Dew Drop Serum", products), "1");
assert.equal(matchProduct("Lip Dew - Rose", products), "2");
assert.equal(matchProduct("Something else", products), null);

const t = tokenSet({ access_token: "x", expires_in: 3600, refresh_token: "r", scope: "read_products" }, 1_000_000);
assert.equal(t.expires_at, 1_000_000 + 3_600_000);
assert.ok(!needsRefresh(t, 1_000_000));
assert.ok(needsRefresh(t, 1_000_000 + 3_500_000));
console.log("ALL SHOPIFY TESTS PASSED");

// ---- Step 39: gifted sample orders ----
import { adminDraftUrl, draftOrderInput, fulfillmentStatus, pickVariant, sampleIdFromOrder, sampleTag } from "../../lib/shopify/shopify.ts";
const sid = "1b4e28ba-2fa1-11d2-883f-0016d3cca427";
const d = draftOrderInput({ variantGid: "gid://shopify/ProductVariant/9", quantity: 2, sampleId: sid, email: "maya@studio.com", currency: "USD", handle: "maya" });
assert.equal(d.appliedDiscount.value, 100);
assert.equal(d.shippingLine.priceWithCurrency.amount, "0.00");
assert.deepEqual(d.tags, ["meravo-seeding", `meravo-sample-${sid}`]);
assert.equal(d.email, "maya@studio.com");
assert.equal("email" in draftOrderInput({ variantGid: "x", quantity: 1, sampleId: sid, email: null, currency: "USD", handle: "m" }), false);
assert.equal(sampleIdFromOrder({ tags: `vip, ${sampleTag(sid)}, meravo-seeding` }), sid);
assert.equal(sampleIdFromOrder({ tags: "vip", note_attributes: [{ name: "meravo_sample", value: sid }] }), sid);
assert.equal(sampleIdFromOrder({ tags: "meravo-sample-not-a-uuid" }), null);
assert.equal(fulfillmentStatus("fulfillments/create", { status: "success", shipment_status: null }), "shipped");
assert.equal(fulfillmentStatus("fulfillments/update", { status: "success", shipment_status: "delivered" }), "delivered");
assert.equal(fulfillmentStatus("fulfillments/update", { status: "success", shipment_status: "failure" }), "lost");
assert.equal(fulfillmentStatus("fulfillments/update", { status: "success", shipment_status: "attempted_delivery" }), "delayed");
assert.equal(fulfillmentStatus("fulfillments/update", { status: "cancelled" }), "cancelled");
assert.equal(pickVariant([{ variant_gid: "a", sku: "LD-1", inventory_quantity: 0, product_status: "active" }, { variant_gid: "b", sku: "LD-2", inventory_quantity: 5, product_status: "active" }], "ld-1")?.variant_gid, "a");
assert.equal(pickVariant([{ variant_gid: "a", sku: null, inventory_quantity: 1, product_status: "draft" }, { variant_gid: "b", sku: null, inventory_quantity: 3, product_status: "active" }], null)?.variant_gid, "b");
assert.equal(adminDraftUrl("dewco.myshopify.com", "gid://shopify/DraftOrder/123"), "https://admin.shopify.com/store/dewco/draft_orders/123");
console.log("ALL SHOPIFY ORDER TESTS PASSED");
