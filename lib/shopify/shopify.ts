import { createHmac, timingSafeEqual } from "node:crypto";

// Shopify connection helpers (pure, unit-tested). Official OAuth "authorization code grant" with
// expiring offline tokens; the code is exchanged only in the kitchen. Nothing here touches the network.

type Env = Record<string, string | undefined>;
export const SCOPES = ["read_products", "read_inventory", "write_draft_orders", "read_orders", "read_fulfillments"] as const;
export const API_VERSION_DEFAULT = "2026-07";
export const SHOP_RE = /^[a-z0-9][a-z0-9-]*\.myshopify\.com$/;

/** The connection settings, or null when Shopify isn't set up / switched on yet. */
export function shopifyConfig(env: Env = process.env) {
  const clientId = env.SHOPIFY_CLIENT_ID, clientSecret = env.SHOPIFY_CLIENT_SECRET, origin = env.APP_ORIGIN;
  if (!clientId || !clientSecret || !origin || env.SHOPIFY_CONNECTIONS_ENABLED !== "true") return null;
  try {
    const u = new URL(origin);
    if (u.protocol !== "https:" || u.pathname !== "/" || u.search || u.hash) return null;
    return { clientId, clientSecret, origin: u.origin, redirectUri: `${u.origin}/api/shopify/callback`, apiVersion: env.SHOPIFY_API_VERSION || API_VERSION_DEFAULT };
  } catch {
    return null;
  }
}

/** Accepts "mybrand", "mybrand.myshopify.com" or an admin URL; returns "mybrand.myshopify.com" or null. */
export function normaliseShop(raw: string): string | null {
  let s = raw.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
  const admin = raw.trim().toLowerCase().match(/admin\.shopify\.com\/store\/([a-z0-9][a-z0-9-]*)/);
  if (admin) s = `${admin[1]}.myshopify.com`;
  if (/^[a-z0-9][a-z0-9-]*$/.test(s)) s = `${s}.myshopify.com`;
  return SHOP_RE.test(s) && s.length <= 100 ? s : null;
}

export function authorizeUrl(shop: string, clientId: string, redirectUri: string, state: string): string {
  const u = new URL(`https://${shop}/admin/oauth/authorize`);
  u.searchParams.set("client_id", clientId);
  u.searchParams.set("scope", SCOPES.join(","));
  u.searchParams.set("redirect_uri", redirectUri);
  u.searchParams.set("state", state);
  return u.toString();
}

const safeEq = (a: string, b: string) => {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

/** OAuth callback check: HMAC-SHA256 (hex) of the other query params, sorted, joined with "&". */
export function verifyCallback(params: URLSearchParams, secret: string): boolean {
  const hmac = params.get("hmac");
  if (!hmac || !secret) return false;
  const message = [...params.entries()].filter(([k]) => k !== "hmac" && k !== "signature")
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([k, v]) => `${k}=${v}`).join("&");
  return safeEq(createHmac("sha256", secret).update(message).digest("hex"), hmac);
}

/** Webhook check: X-Shopify-Hmac-Sha256 = base64 HMAC-SHA256 of the raw body. */
export function verifyWebhook(rawBody: string, header: string | null, secret: string): boolean {
  if (!header || !secret) return false;
  return safeEq(createHmac("sha256", secret).update(rawBody, "utf8").digest("base64"), header);
}

/** Missing scopes the merchant didn't grant. */
export function missingScopes(granted: string): string[] {
  const g = new Set(granted.split(",").map((s) => s.trim()));
  // write_* implies read_* on Shopify.
  return SCOPES.filter((s) => !g.has(s) && !(s.startsWith("read_") && g.has(s.replace("read_", "write_"))));
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
/** Links a Shopify product to a Meravo product by name (exact after tidying, or one contains the other). */
export function matchProduct(title: string, products: { id: string; name: string }[]): string | null {
  const t = norm(title);
  const exact = products.find((p) => norm(p.name) === t);
  if (exact) return exact.id;
  const partial = products.filter((p) => norm(p.name).length >= 4 && (t.includes(norm(p.name)) || norm(p.name).includes(t)));
  return partial.length === 1 ? partial[0].id : null;
}

export type TokenSet = { access_token: string; refresh_token: string | null; expires_at: number | null; scope: string };
/** Turns Shopify's token response into what we keep (expiry as epoch ms). */
export function tokenSet(r: { access_token: string; scope?: string; expires_in?: number; refresh_token?: string }, now = Date.now()): TokenSet {
  return { access_token: r.access_token, refresh_token: r.refresh_token ?? null, expires_at: r.expires_in ? now + r.expires_in * 1000 : null, scope: r.scope ?? "" };
}
export const needsRefresh = (t: TokenSet, now = Date.now()) => t.expires_at !== null && t.expires_at - now < 120_000;

// ---------------------------------------------------------------------------
// Gifted sample orders (Step 39)
// ---------------------------------------------------------------------------
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const SAMPLE_TAG = "meravo-seeding";
export const sampleTag = (sampleId: string) => `meravo-sample-${sampleId.toLowerCase()}`;

export type VariantRow = { variant_gid: string; sku: string | null; inventory_quantity: number | null; product_status: string | null };
/** The variant to ship: the sample's SKU if given, else the active variant with the most stock. */
export function pickVariant(variants: VariantRow[], sku: string | null): VariantRow | null {
  const live = variants.filter((v) => !v.product_status || v.product_status === "active");
  if (sku) {
    const bySku = live.find((v) => v.sku && v.sku.trim().toLowerCase() === sku.trim().toLowerCase());
    if (bySku) return bySku;
  }
  return [...live].sort((a, b) => (b.inventory_quantity ?? 0) - (a.inventory_quantity ?? 0))[0] ?? null;
}

/** A $0 draft order: 100% off, free shipping, tagged so the order can be matched back to the sample. */
export function draftOrderInput(i: { variantGid: string; quantity: number; sampleId: string; email: string | null; currency: string; handle: string }) {
  return {
    lineItems: [{ variantId: i.variantGid, quantity: Math.max(1, Math.min(10, Math.round(i.quantity))) }],
    appliedDiscount: { value: 100, valueType: "PERCENTAGE", title: "Creator sample", description: "Gifted by the brand via Meravo" },
    shippingLine: { title: "Creator sample (free)", priceWithCurrency: { amount: "0.00", currencyCode: i.currency } },
    tags: [SAMPLE_TAG, sampleTag(i.sampleId)],
    note: `Creator sample for @${i.handle.slice(0, 40)} (no charge). Created by Meravo.`,
    customAttributes: [{ key: "meravo_sample", value: i.sampleId }],
    ...(i.email ? { email: i.email } : {}),
  };
}

/** Finds the Meravo sample id on a Shopify order (tag or order attribute), or null. */
export function sampleIdFromOrder(o: { tags?: string | null; note_attributes?: { name?: string; value?: string }[] | null }): string | null {
  for (const t of (o.tags ?? "").split(",").map((x) => x.trim().toLowerCase())) {
    const m = t.match(/^meravo-sample-([0-9a-f-]{36})$/);
    if (m && UUID.test(m[1])) return m[1];
  }
  for (const a of o.note_attributes ?? []) if (a?.name === "meravo_sample" && a.value && UUID.test(a.value)) return a.value.toLowerCase();
  return null;
}

/** Shopify fulfillment news → the sample status it means (null = nothing to record). */
export function fulfillmentStatus(topic: string, f: { status?: string | null; shipment_status?: string | null }): "shipped" | "delivered" | "delayed" | "lost" | "cancelled" | null {
  const ship = (f.shipment_status ?? "").toLowerCase();
  const st = (f.status ?? "").toLowerCase();
  if (st === "cancelled" || st === "error" || st === "failure") return st === "cancelled" ? "cancelled" : "lost";
  if (ship === "delivered") return "delivered";
  if (ship === "failure") return "lost";
  if (ship === "attempted_delivery" || ship === "delayed") return "delayed";
  if (topic === "fulfillments/create" || ["in_transit", "out_for_delivery", "confirmed", "label_printed", "label_purchased", "ready_for_pickup", "picked_up"].includes(ship) || st === "success") return "shipped";
  return null;
}

export const adminDraftUrl = (shop: string, draftGid: string) =>
  `https://admin.shopify.com/store/${shop.replace(/\.myshopify\.com$/, "")}/draft_orders/${draftGid.split("/").pop()}`;
