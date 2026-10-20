import { createClient } from "@/lib/supabase/server";
import { ActionForm } from "@/components/action-form";
import { inputClass } from "@/lib/ui";
import { shopifyConfig } from "@/lib/shopify/shopify";
import { connectShopify, disconnectShopify, refreshShopify } from "./shopify-actions";

const NOTICE: Record<string, string> = {
  verifying: "Shopify approved. Meravo is finishing the connection and reading your products (about a minute).",
  syncing: "Refreshing products and stock…", disconnected: "Shopify disconnected.",
  expired: "That approval expired. Please connect again.", invalid: "That approval couldn't be verified. Please connect again.",
  cancelled: "Connection cancelled.", queue: "Approved, but the kitchen couldn't be reached. Please connect again.", setup: "Shopify isn't switched on for Meravo yet.",
};
const STATUS: Record<string, string> = { connected: "Connected", checking: "Finishing…", needs_attention: "Needs attention", disconnected: "Not connected" };

/** Shopify: products, stock and (next step) gifted sample orders through the brand's own store. */
export async function ShopifyCard({ orgId, isOwner, notice }: { orgId: string; isOwner: boolean; notice?: string }) {
  const supabase = await createClient();
  const [{ data: c }, { count }] = await Promise.all([
    supabase.from("shopify_connections").select("shop_domain, status, shop_name, error, checked_at, synced_at").eq("org_id", orgId).maybeSingle(),
    supabase.from("shopify_variants").select("variant_gid", { count: "exact", head: true }).eq("org_id", orgId),
  ]);
  const available = !!shopifyConfig() && !!process.env.TRIGGER_SECRET_KEY;
  const status = c?.status ?? "disconnected";
  return (
    <section className="mt-8 rounded-xl border border-current/15 p-5" aria-labelledby="shopify-title">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="shopify-title" className="text-lg font-semibold">Shopify</h2>
        <span className={`rounded-full px-3 py-0.5 text-xs font-semibold ${status === "connected" ? "bg-emerald-700 text-white" : status === "needs_attention" ? "bg-amber-200 text-amber-950" : "bg-current/10"}`}>{STATUS[status]}</span>
      </div>
      <p className="mt-1 max-w-3xl text-sm opacity-80">
        Reads your products and stock, so Meravo can warn you before approving a sample that&apos;s out of stock. Next, it will create gifted
        sample orders in your store (your normal warehouse ships them) and follow their delivery. TikTok Shop samples never go through Shopify,
        so nothing ships twice. Meravo never sees or stores creators&apos; addresses.
      </p>
      {notice && NOTICE[notice] && <p className="mt-3 rounded-lg border border-current/20 px-4 py-2 text-sm">{NOTICE[notice]}</p>}
      {c?.shop_domain && status !== "disconnected" && (
        <p className="mt-3 text-sm"><span className="font-medium">{c.shop_name ?? c.shop_domain}</span> <span className="opacity-75">· {c.shop_domain}{count ? ` · ${count} product variants synced` : ""}{c.synced_at ? ` · stock updated ${new Date(c.synced_at).toLocaleString("en-US", { timeZone: "America/New_York", dateStyle: "medium", timeStyle: "short" })}` : ""}</span></p>
      )}
      {c?.error && <p className="mt-2 text-sm text-red-800">{c.error}</p>}
      {!available ? (
        <p className="mt-3 text-sm opacity-80">Not switched on for Meravo yet: the Meravo Shopify app needs to be created first (setup steps are in the build notes).</p>
      ) : !isOwner ? (
        <p className="mt-3 text-sm opacity-80">Only this brand&apos;s owner can connect Shopify.</p>
      ) : status === "connected" || status === "needs_attention" || status === "checking" ? (
        <div className="mt-3 flex flex-wrap gap-2">
          {status === "connected" && <ActionForm action={refreshShopify.bind(null, orgId)}><button className="secondary-button">Refresh products and stock</button></ActionForm>}
          <ActionForm action={disconnectShopify.bind(null, orgId)}><button className="secondary-button">Disconnect</button></ActionForm>
        </div>
      ) : null}
      {available && isOwner && status !== "connected" && status !== "checking" && (
        <ActionForm action={connectShopify.bind(null, orgId)} className="mt-3 flex flex-wrap items-end gap-2 text-sm">
          <label className="flex flex-col gap-1"><span className="font-medium">Your store address</span>
            <input name="shop" required placeholder="yourbrand.myshopify.com" defaultValue={c?.shop_domain ?? ""} className={`${inputClass} w-72`} /></label>
          <button className="primary-button">Connect Shopify</button>
          <span className="basis-full text-xs opacity-75">You&apos;ll approve on Shopify: read products and stock, create draft orders, read orders. You can remove access any time in Shopify.</span>
        </ActionForm>
      )}
    </section>
  );
}
