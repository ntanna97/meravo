import { logger, task } from "@trigger.dev/sdk";
import { withOrg } from "../../lib/db/worker";
import { matchProduct, validAdDays, validOrderLines } from "../../lib/commerce/imports";
import { validShopVideos } from "../../lib/briefs/videos";
import { matchSkuProduct, validSkuSales } from "../../lib/sku/imports";
import { labelShopVideos } from "./label-shop-videos";

type Payload = { uploadId: string; orgId: string };

// Saves one TikTok Shop orders export, TikTok Ads spend export, TikTok Shop video performance export,
// or an Amazon / website (Shopify) sales export for SKU prioritization.
// Runs as the one-brand kitchen key; all-or-nothing in one transaction. No AI, no spend.
export const importCommerce = task({
  id: "import-commerce",
  maxDuration: 300,
  concurrency: { perKey: 1 },
  retry: { maxAttempts: 2 },
  run: async ({ uploadId, orgId }: Payload, { ctx }) => {
    try {
      const result = await withOrg(orgId, async (tx) => {
        const [up] = await tx`select id, kind, status, rows from public.commerce_uploads where id = ${uploadId} for update`;
        if (!up) throw new Error("Upload not found for this brand");
        if (up.status === "completed") return { alreadyDone: true };
        await tx`update public.commerce_uploads set status = 'running', run_id = ${ctx.run.id}, error = null where id = ${uploadId}`;

        let saved = 0;
        let start: string | null = null;
        let end: string | null = null;
        const span = (d: string) => { if (!start || d < start) start = d; if (!end || d > end) end = d; };

        if (up.kind === "shop_orders") {
          const lines = validOrderLines(up.rows);
          if (!lines.length) throw new Error("No usable order rows in this upload.");
          const products = (await tx`select id, name from public.products`) as unknown as { id: string; name: string }[];
          const rows = lines.map((l) => {
            span(l.order_date);
            return {
              org_id: orgId, upload_id: uploadId, order_ref: l.order_ref, line_no: l.line_no, order_date: l.order_date,
              status: l.status, product_id: matchProduct(l.product_name, products), product_name: l.product_name, sku: l.sku,
              quantity: l.quantity, net_sales_usd: l.net_sales, refund_usd: l.refund,
            };
          });
          for (let i = 0; i < rows.length; i += 500) {
            await tx`insert into public.shop_order_lines ${tx(rows.slice(i, i + 500),
              "org_id", "upload_id", "order_ref", "line_no", "order_date", "status", "product_id", "product_name", "sku",
              "quantity", "net_sales_usd", "refund_usd")} on conflict do nothing`;
          }
          saved = rows.length;
        } else if (up.kind === "shop_videos") {
          const vids = validShopVideos(up.rows);
          if (!vids.length) throw new Error("No usable video rows in this upload.");
          const products = (await tx`select id, name from public.products`) as unknown as { id: string; name: string }[];
          const rows = vids.map((v) => {
            if (v.posted_on) span(v.posted_on);
            return {
              org_id: orgId, upload_id: uploadId, video_ref: v.video_ref, tiktok_id: v.tiktok_id ?? null, creator: v.creator ?? null,
              posted_on: v.posted_on ?? null, caption: v.caption ?? null, product_name: v.product_name ?? null,
              product_id: v.product_name ? matchProduct(v.product_name, products) : null,
              views: v.views, gmv_usd: v.gmv, orders: v.orders ?? null,
            };
          });
          for (let i = 0; i < rows.length; i += 500) {
            await tx`insert into public.shop_videos ${tx(rows.slice(i, i + 500),
              "org_id", "upload_id", "video_ref", "tiktok_id", "creator", "posted_on", "caption", "product_name", "product_id",
              "views", "gmv_usd", "orders")} on conflict do nothing`;
          }
          saved = rows.length;
        } else if (up.kind === "amazon_sales" || up.kind === "dtc_sales") {
          // SKU prioritization: units and sales per SKU per period from Amazon or the brand's own website.
          const want = up.kind === "amazon_sales" ? "amazon" : "dtc";
          const sales = validSkuSales(up.rows).filter((r) => r.channel === want);
          if (!sales.length) throw new Error("No usable sales rows in this upload.");
          const products = (await tx`select id, name from public.products`) as unknown as { id: string; name: string }[];
          const rows = sales.map((r) => {
            span(r.period_start); span(r.period_end);
            return {
              org_id: orgId, upload_id: uploadId, channel: r.channel, period_start: r.period_start, period_end: r.period_end,
              row_key: (r.sku ?? r.asin ?? r.product_name).toLowerCase().slice(0, 300), sku: r.sku ?? null, asin: r.asin ?? null,
              product_name: r.product_name, product_id: matchSkuProduct({ sku: r.sku ?? null, product_name: r.product_name }, products),
              units: r.units, sales_usd: r.sales, sessions: r.sessions ?? null, returns_units: r.returns ?? null,
            };
          });
          for (let i = 0; i < rows.length; i += 500) {
            await tx`insert into public.channel_sku_sales ${tx(rows.slice(i, i + 500),
              "org_id", "upload_id", "channel", "period_start", "period_end", "row_key", "sku", "asin", "product_name", "product_id",
              "units", "sales_usd", "sessions", "returns_units")} on conflict do nothing`;
          }
          saved = rows.length;
        } else {
          const days = validAdDays(up.rows);
          if (!days.length) throw new Error("No usable ad rows in this upload.");
          const rows = days.map((d) => {
            span(d.day);
            return {
              org_id: orgId, upload_id: uploadId, day: d.day, campaign: d.campaign, spend_usd: d.spend,
              impressions: d.impressions ?? null, clicks: d.clicks ?? null, conversions: d.conversions ?? null, gmv_usd: d.gmv ?? null,
            };
          });
          for (let i = 0; i < rows.length; i += 500) {
            await tx`insert into public.ad_spend_daily ${tx(rows.slice(i, i + 500),
              "org_id", "upload_id", "day", "campaign", "spend_usd", "impressions", "clicks", "conversions", "gmv_usd")} on conflict do nothing`;
          }
          saved = rows.length;
        }

        await tx`
          update public.commerce_uploads
          set status = 'completed', saved_rows = ${saved}, period_start = ${start}, period_end = ${end}, completed_at = now()
          where id = ${uploadId}`;
        logger.log("Commerce upload saved", { kind: up.kind, saved });
        return { saved, kind: up.kind as string };
      });
      // Video exports: label the new videos next (separate job, so a labelling hiccup never loses the upload).
      if ("kind" in result && result.kind === "shop_videos") {
        await labelShopVideos.trigger({ orgId }, { concurrencyKey: orgId, idempotencyKey: `label-videos-${uploadId}`, tags: [`org_${orgId}`] });
      }
      return result;
    } catch (err) {
      const message = (err instanceof Error ? err.message : "Unknown error").slice(0, 500);
      await withOrg(orgId, (tx) => tx`
        update public.commerce_uploads set status = 'failed', error = ${message}, completed_at = now()
        where id = ${uploadId} and status <> 'completed'`).catch(() => undefined);
      throw err;
    }
  },
});
