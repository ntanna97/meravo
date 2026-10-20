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
assert.equal(url.searchParams.get("scope"), "read_products,read_inventory,write_draft_orders,read_orders");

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

assert.deepEqual(missingScopes("read_products,read_inventory,write_draft_orders,read_orders"), []);
assert.deepEqual(missingScopes("write_products,read_inventory,write_draft_orders"), ["read_orders"]);

const products = [{ id: "1", name: "Dew Drop Serum" }, { id: "2", name: "Lip Dew" }];
assert.equal(matchProduct("Dew Drop Serum", products), "1");
assert.equal(matchProduct("Lip Dew - Rose", products), "2");
assert.equal(matchProduct("Something else", products), null);

const t = tokenSet({ access_token: "x", expires_in: 3600, refresh_token: "r", scope: "read_products" }, 1_000_000);
assert.equal(t.expires_at, 1_000_000 + 3_600_000);
assert.ok(!needsRefresh(t, 1_000_000));
assert.ok(needsRefresh(t, 1_000_000 + 3_500_000));
console.log("ALL SHOPIFY TESTS PASSED");
