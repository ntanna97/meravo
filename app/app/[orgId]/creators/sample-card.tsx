import { ActionForm } from "@/components/action-form";
import { Status, type Tone } from "@/components/status";
import { inputClass } from "@/lib/ui";
import { EXCEPTIONS, PATHS, SAMPLE_STATUSES, TRANSITIONS, type SamplePath, type SampleStatus } from "@/lib/creators/samples";
import { checkShopifyOrder, moveSample, orderInShopify } from "./crm-actions";
import type { ShopifyOrderRow } from "./stock";

export type SampleRow = {
  id: string; creator_id: string; product_id: string; campaign_id: string | null; path: SamplePath; sku: string | null; quantity: number;
  product_cost_usd: number; shipping_cost_usd: number; fulfillment_owner: string | null; note: string | null; status: SampleStatus;
  source_system: string | null; external_order_id: string | null; created_at: string; updated_at: string;
};
export type SampleEventRow = { sample_id: string; from_status: string | null; status: SampleStatus; note: string | null; external_order_id: string | null; tracking_ref: string | null; created_at: string };

const usd = (n: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(n);
const when = (s: string) => new Date(s).toLocaleString("en-US", { timeZone: "America/New_York", dateStyle: "medium", timeStyle: "short" });
const SYSTEM: Record<string, string> = { tiktok_shop: "TikTok Shop", shopify: "Shopify", other: "Other system" };
export const STATUS_TONE = (s: SampleStatus): Tone =>
  s === "delivered" ? "good" : EXCEPTIONS.includes(s) ? "warn" : "neutral";
const STRUCK: SampleStatus[] = ["rejected", "cancelled", "duplicate"];

/** One sample: details, history and the allowed next steps. */
export function SampleCard({ orgId, sample, events, back, title, isOwner, stock, shopify }: {
  orgId: string; sample: SampleRow; events: SampleEventRow[]; back: string; title: string; isOwner: boolean;
  /** Units in stock in Shopify for this product (null = not connected / not linked). */
  stock?: number | null;
  /** Shopify connection, this sample's draft order, and the creator's current emails. */
  shopify?: { connected: boolean; order: ShopifyOrderRow | null; emails: { id: string; value: string }[] };
}) {
  const next = TRANSITIONS[sample.status].filter((s) => s !== "approved" || isOwner);
  return (
    <article className="rounded-xl border border-current/15 p-4 text-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="font-medium">{title}</p>
        <Status tone={STATUS_TONE(sample.status)} className={STRUCK.includes(sample.status) ? "line-through" : ""}>{SAMPLE_STATUSES[sample.status]}</Status>
      </div>
      <p className="mt-1 opacity-80">
        {PATHS[sample.path]} · {sample.quantity} × {sample.sku ?? "item"} · cost {usd(Number(sample.product_cost_usd) + Number(sample.shipping_cost_usd))}
        {sample.external_order_id ? ` · ${SYSTEM[sample.source_system ?? "other"]} order ${sample.external_order_id}` : ""}
        {sample.fulfillment_owner ? ` · shipped by ${sample.fulfillment_owner}` : ""}
      </p>
      {sample.note && <p className="mt-1 opacity-80">Note: {sample.note}</p>}
      {sample.path === "gifted" && stock !== undefined && stock !== null && ["awaiting_approval", "approved", "out_of_stock"].includes(sample.status) && (
        <p className={`mt-1 ${stock <= 0 ? "font-semibold text-red-800" : stock < sample.quantity * 3 ? "text-amber-900" : "opacity-80"}`}>
          Shopify stock: {stock <= 0 ? "out of stock" : `${stock} left`}
        </p>
      )}
      {sample.path === "gifted" && shopify?.connected && <ShopifyOrder orgId={orgId} sample={sample} back={back} {...shopify} />}
      {events.length > 0 && (
        <ol className="mt-2 space-y-0.5 text-xs opacity-80">
          {events.map((e, i) => <li key={i}>{when(e.created_at)} · {SAMPLE_STATUSES[e.status]}{e.tracking_ref ? ` · tracking ${e.tracking_ref}` : ""}{e.note ? ` · “${e.note}”` : ""}</li>)}
        </ol>
      )}
      {next.length > 0 && (
        <details className="mt-3">
          <summary className="cursor-pointer font-medium">Update status</summary>
          <ActionForm action={moveSample.bind(null, orgId, sample.id, back)} className="mt-2 grid gap-2 sm:grid-cols-2">
            <label className="flex flex-col gap-1"><span className="opacity-80">New status</span>
              <select name="status" required defaultValue={next[0]} className={inputClass}>{next.map((s) => <option key={s} value={s}>{SAMPLE_STATUSES[s]}</option>)}</select></label>
            {next.includes("order_created") && (
              <>
                <label className="flex flex-col gap-1"><span className="opacity-80">Order ID (when creating the order)</span><input name="external_order_id" maxLength={64} className={inputClass} /></label>
                <label className="flex flex-col gap-1"><span className="opacity-80">Order lives in</span>
                  <select name="source_system" defaultValue={sample.path === "tiktok_native" ? "tiktok_shop" : "shopify"} className={inputClass}>
                    {(sample.path === "tiktok_native" ? ["tiktok_shop"] : ["shopify", "other"]).map((k) => <option key={k} value={k}>{SYSTEM[k]}</option>)}
                  </select></label>
              </>
            )}
            <label className="flex flex-col gap-1"><span className="opacity-80">Tracking reference (optional)</span><input name="tracking_ref" maxLength={100} className={inputClass} /></label>
            <label className="flex flex-col gap-1"><span className="opacity-80">Note (optional)</span><input name="note" maxLength={500} className={inputClass} /></label>
            <div className="sm:col-span-2"><button className="secondary-button">Save</button></div>
          </ActionForm>
          {!isOwner && sample.status === "awaiting_approval" && <p className="mt-2 text-xs opacity-75">Only a brand owner can approve a sample.</p>}
        </details>
      )}
    </article>
  );
}

const ORDER_STATUS: Record<string, string> = {
  pending: "Creating the Shopify order…", running: "Creating the Shopify order…", draft_created: "Draft order ready in Shopify",
  invoice_sent: "Free checkout link emailed to the creator", ordered: "Order placed in Shopify", failed: "Couldn't create the order", blocked: "Couldn't create the order",
};

/** Gifted samples: create a $0 draft order in the brand's Shopify store, then follow it. */
function ShopifyOrder({ orgId, sample, back, order, emails }: { orgId: string; sample: SampleRow; back: string; order: ShopifyOrderRow | null; emails: { id: string; value: string }[] }) {
  const retry = !order || ["failed", "blocked"].includes(order.status);
  return (
    <div className="mt-3 rounded-lg border border-current/15 p-3">
      <p className="font-medium">Shopify order</p>
      {order && (
        <>
          <p className={`mt-1 ${retry ? "text-red-800" : "opacity-80"}`}>{ORDER_STATUS[order.status] ?? order.status}{order.order_id ? ` · order ${order.order_id}` : ""}</p>
          {order.error && <p className="mt-1 text-xs opacity-80">{order.error}</p>}
          <div className="mt-2 flex flex-wrap gap-2">
            {order.admin_url && <a href={order.admin_url} target="_blank" rel="noreferrer" className="secondary-button">Open in Shopify</a>}
            {order.admin_url && (
              <ActionForm action={checkShopifyOrder.bind(null, orgId, order.id, back)}><button className="secondary-button">Check Shopify for updates</button></ActionForm>
            )}
          </div>
          {order.status === "draft_created" && order.mode === "manual" && (
            <p className="mt-2 text-xs opacity-75">Open it in Shopify, add the creator&apos;s address there and complete the order (it costs $0). Meravo picks up the order and its shipping updates.</p>
          )}
        </>
      )}
      {retry && sample.status === "approved" && (
        <ActionForm action={orderInShopify.bind(null, orgId, sample.id, back)} className="mt-2 space-y-2">
          <p className="opacity-80">Makes a $0 order (100% off, free shipping, tagged &ldquo;meravo-seeding&rdquo;) so your normal warehouse ships it. Meravo never sees the address.</p>
          <label className="flex items-start gap-2">
            <input type="radio" name="mode" value="invoice" defaultChecked={emails.length > 0} disabled={emails.length === 0} />
            <span>Email the creator a free checkout link: they type their own address into Shopify.{emails.length === 0 && " (Add their email on the Conversation tab first.)"}</span>
          </label>
          {emails.length > 0 && (
            <select name="contact_id" className={inputClass} defaultValue={emails[0].id}>{emails.map((e) => <option key={e.id} value={e.id}>{e.value}</option>)}</select>
          )}
          <label className="flex items-start gap-2">
            <input type="radio" name="mode" value="manual" defaultChecked={emails.length === 0} />
            <span>Just make the draft: I&apos;ll add the address in Shopify myself.</span>
          </label>
          <button className="secondary-button">Create Shopify order</button>
        </ActionForm>
      )}
    </div>
  );
}
