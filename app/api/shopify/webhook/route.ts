import { NextResponse, type NextRequest } from "next/server";
import { tasks } from "@trigger.dev/sdk";
import { SHOP_RE, shopifyConfig, verifyWebhook } from "@/lib/shopify/shopify";
import type { shopifyEvent } from "@/src/trigger/shopify-events";

const HANDLED = new Set(["orders/create", "orders/cancelled", "fulfillments/create", "fulfillments/update", "app/uninstalled", "shop/redact"]);
// Shopify's mandatory privacy webhooks. Meravo stores no Shopify customer data, so there's nothing to send or erase.
const PRIVACY_ONLY = new Set(["customers/data_request", "customers/redact"]);

// Only the fields Meravo needs travel on: never customer names, emails, addresses or phone numbers.
function minimal(topic: string, p: Record<string, unknown>): Record<string, unknown> {
  const str = (v: unknown) => (typeof v === "string" || typeof v === "number" ? String(v).slice(0, 200) : null);
  if (topic.startsWith("orders/")) {
    // Only Meravo's own sample marker is kept from the order's notes.
    const notes = Array.isArray(p.note_attributes) ? (p.note_attributes as { name?: unknown; value?: unknown }[]) : [];
    const marker = notes.find((n) => n?.name === "meravo_sample");
    return { id: str(p.id), name: str(p.name), tags: str(p.tags), cancelled_at: str(p.cancelled_at), fulfillment_status: str(p.fulfillment_status),
      note_attributes: marker ? [{ name: "meravo_sample", value: str(marker.value) }] : [] };
  }
  if (topic.startsWith("fulfillments/")) return { id: str(p.id), order_id: str(p.order_id), status: str(p.status), shipment_status: str(p.shipment_status), tracking_number: str(p.tracking_number) };
  return {};
}

// Verify Shopify's signature, then hand the event to the kitchen. No other work here.
export async function POST(request: NextRequest) {
  const cfg = shopifyConfig();
  const body = await request.text();
  if (!cfg || !verifyWebhook(body, request.headers.get("x-shopify-hmac-sha256"), cfg.clientSecret))
    return NextResponse.json({ error: "bad signature" }, { status: 401 });
  const topic = request.headers.get("x-shopify-topic") ?? "";
  const shop = (request.headers.get("x-shopify-shop-domain") ?? "").toLowerCase();
  if (PRIVACY_ONLY.has(topic)) return NextResponse.json({ ok: true });
  if (!HANDLED.has(topic) || !SHOP_RE.test(shop)) return NextResponse.json({ ignored: true });
  let payload: Record<string, unknown>;
  try { payload = minimal(topic, JSON.parse(body) as Record<string, unknown>); } catch { return NextResponse.json({ error: "bad body" }, { status: 400 }); }
  const id = request.headers.get("x-shopify-event-id") ?? request.headers.get("x-shopify-webhook-id") ?? "";
  await tasks.trigger<typeof shopifyEvent>("shopify-event", { topic, shop, payload },
    id ? { idempotencyKey: `shopify-evt-${id}` } : undefined);
  return NextResponse.json({ ok: true });
}
