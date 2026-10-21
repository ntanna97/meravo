import { logger, schedules, task, wait } from "@trigger.dev/sdk";
import { ApifyClient } from "apify-client";
import { withWorker } from "../../lib/db/worker";
import { EST_RUN_USD, MARKET_ACTOR, mapMarketProduct, marketMonthlyCapUsd, snapshotInput, todayNY, trackerEnabled, type MarketProductRow } from "../../lib/market/sales";

const TERMINAL = new Set(["SUCCEEDED", "FAILED", "ABORTED", "TIMED-OUT"]);

// Daily snapshot of TikTok Shop's public "sold" counts for skincare products (DELIBERATE EXCEPTION, Neil
// 2026-10-21: public product pages via Apify, no shopper data). A shared market dataset with no brand in it,
// so it is written with withWorker (no brand declared); its RLS lets only the kitchen write these tables.
export const marketSnapshot = task({
  id: "market-snapshot",
  maxDuration: 1800,
  concurrency: { total: 1 },
  retry: { maxAttempts: 1 },
  run: async ({ manual }: { manual?: boolean }, { ctx }) => {
    if (!trackerEnabled()) return { skipped: "SALES_TRACKER_ENABLED is not true" };
    const date = todayNY();
    const claimed = await withWorker(async (tx) => {
      const [{ spent }] = await tx`
        select coalesce(sum(cost_usd), 0)::float8 as spent from public.market_runs where created_at >= date_trunc('month', now())`;
      const remaining = marketMonthlyCapUsd() - Number(spent);
      if (remaining < EST_RUN_USD) {
        await tx`insert into public.market_runs (snapshot_date, status, error, run_id, completed_at)
                 values (${date}, 'skipped', ${`Monthly tracker budget used ($${marketMonthlyCapUsd()}).`}, ${ctx.run.id}, now())`;
        return null;
      }
      const [r] = await tx`
        insert into public.market_runs (snapshot_date, run_id) values (${date}, ${ctx.run.id})
        on conflict do nothing returning id`;
      return r ? { runId: r.id as string, remaining } : null;
    });
    if (!claimed) return { skipped: "budget used or today's snapshot already taken" };
    const finish = (status: "completed" | "failed", fields: { found?: number; added?: number; cost?: number; error?: string }) => withWorker((tx) => tx`
      update public.market_runs set status = ${status}, products_found = ${fields.found ?? 0}, new_products = ${fields.added ?? 0},
        cost_usd = ${fields.cost ?? 0}, error = ${fields.error?.slice(0, 500) ?? null}, completed_at = now()
      where id = ${claimed.runId}`);

    try {
      if (!process.env.APIFY_TOKEN) throw new Error("APIFY_TOKEN is not set in the kitchen");
      const client = new ApifyClient({ token: process.env.APIFY_TOKEN });
      const started = await client.actor(MARKET_ACTOR).start(snapshotInput(), { maxTotalChargeUsd: Math.min(claimed.remaining, 1), memory: 1024 });
      await withWorker((tx) => tx`update public.market_runs set apify_run_id = ${started.id} where id = ${claimed.runId}`);
      let run = started;
      for (let i = 0; i < 80 && !TERMINAL.has(run.status); i++) {
        await wait.for({ seconds: 20 });
        run = (await client.run(started.id).get()) ?? run;
      }
      if (run.status !== "SUCCEEDED") throw new Error(`Apify run ended with status ${run.status}`);
      const items: Record<string, unknown>[] = [];
      for (let offset = 0; ; offset += 1000) {
        const page = await client.dataset(run.defaultDatasetId).listItems({ offset, limit: 1000, clean: true });
        items.push(...(page.items as Record<string, unknown>[]));
        if (page.items.length < 1000) break;
      }
      const byId = new Map<string, MarketProductRow>();
      for (const it of items) { const p = mapMarketProduct(it); if (p && !byId.has(p.external_id)) byId.set(p.external_id, p); }
      const rows = [...byId.values()];
      const final = (await client.run(started.id).get()) ?? run;
      const cost = Number((final.usageTotalUsd ?? EST_RUN_USD).toFixed(4));

      const added = await withWorker(async (tx) => {
        let added = 0;
        for (const p of rows) {
          const [m] = await tx`
            insert into public.market_products (external_id, title, brand, shop_name, shop_external_id, categories, url, found_by,
              latest_sold_count, latest_price, currency, rating, review_count)
            values (${p.external_id}, ${p.title}, ${p.brand}, ${p.shop_name}, ${p.shop_external_id}, ${p.categories}, ${p.url}, ${p.found_by},
              ${p.sold_count}, ${p.price}, ${p.currency}, ${p.rating}, ${p.review_count})
            on conflict (external_id) do update set title = excluded.title, brand = coalesce(excluded.brand, market_products.brand),
              shop_name = coalesce(excluded.shop_name, market_products.shop_name), latest_sold_count = excluded.latest_sold_count,
              latest_price = excluded.latest_price, rating = excluded.rating, review_count = excluded.review_count, last_seen_at = now()
            returning id, (xmax = 0) as inserted`;
          if (m.inserted) added++;
          await tx`
            insert into public.market_snapshots (product_id, snapshot_date, sold_count, price, rating, review_count)
            values (${m.id}, ${date}, ${p.sold_count}, ${p.price}, ${p.rating}, ${p.review_count})
            on conflict (product_id, snapshot_date) do update set sold_count = excluded.sold_count, price = excluded.price,
              rating = excluded.rating, review_count = excluded.review_count, taken_at = now()`;
        }
        return added;
      });
      await finish("completed", { found: rows.length, added, cost });
      logger.log("Market snapshot saved", { date, products: rows.length, added, cost, manual: Boolean(manual) });
      return { date, products: rows.length, added, cost };
    } catch (err) {
      await finish("failed", { error: err instanceof Error ? err.message : "Unknown error" }).catch(() => undefined);
      throw err;
    }
  },
});

// Every morning (New York). Does nothing until SALES_TRACKER_ENABLED=true is set in Trigger.dev.
export const dailyMarketSnapshot = schedules.task({
  id: "daily-market-snapshot",
  cron: { pattern: "30 6 * * *", timezone: "America/New_York" },
  maxDuration: 120,
  run: async () => {
    if (!trackerEnabled()) return { skipped: "tracker is switched off" };
    await marketSnapshot.trigger({}, { idempotencyKey: `market-${todayNY()}` });
    return { queued: todayNY() };
  },
});
