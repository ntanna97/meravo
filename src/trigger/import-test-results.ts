import { logger, task } from "@trigger.dev/sdk";
import { withOrg } from "../../lib/db/worker";
import { validateDailyRows } from "../../lib/experiments/results";
import { analyzeTest } from "../../lib/experiments/analyze";

type Payload = { uploadId: string; orgId: string };

// Saves one uploaded TikTok Ads report for a test and computes the readout against the
// locked plan. Runs as the one-brand kitchen key. All-or-nothing in one transaction.
// No AI, no spend.
export const importTestResults = task({
  id: "import-test-results",
  maxDuration: 120,
  concurrency: { perKey: 1 },
  retry: { maxAttempts: 2 },
  run: async ({ uploadId, orgId }: Payload, { ctx }) => {
    try {
      return await withOrg(orgId, async (tx) => {
        const [up] = await tx`
          select id, experiment_id, status, rows from public.experiment_uploads where id = ${uploadId} for update`;
        if (!up) throw new Error("Upload not found for this brand");
        if (up.status === "completed") return { alreadyDone: true };
        await tx`update public.experiment_uploads set status = 'running', run_id = ${ctx.run.id}, error = null where id = ${uploadId}`;

        const [exp] = await tx`
          select e.id, e.status, e.primary_metric, e.days, e.start_date::text as start_date, a.max_spend_usd
          from public.experiments e
          left join public.experiment_approvals a on a.experiment_id = e.id
          where e.id = ${up.experiment_id}`;
        if (!exp || !["approved", "running", "completed"].includes(exp.status)) throw new Error("This test isn't approved.");

        const rows = validateDailyRows(up.rows).map((r) => ({
          ...r, clicks: r.clicks ?? null, video_views: r.video_views ?? null, hook_views: r.hook_views ?? null,
          engagements: r.engagements ?? null, add_to_carts: r.add_to_carts ?? null, conversions: r.conversions ?? null, gmv: r.gmv ?? null,
        }));
        if (rows.length === 0) throw new Error("No usable rows in this upload.");

        await tx`insert into public.experiment_daily_results ${tx(
          rows.map((r) => ({
            org_id: orgId, experiment_id: exp.id, upload_id: uploadId, variant: r.variant, day: r.day,
            spend_usd: r.spend, impressions: r.impressions, clicks: r.clicks ?? null, video_views: r.video_views ?? null,
            hook_views: r.hook_views ?? null, engagements: r.engagements ?? null, add_to_carts: r.add_to_carts ?? null,
            conversions: r.conversions ?? null, gmv_usd: r.gmv ?? null,
          })),
          "org_id", "experiment_id", "upload_id", "variant", "day", "spend_usd", "impressions", "clicks",
          "video_views", "hook_views", "engagements", "add_to_carts", "conversions", "gmv_usd",
        )}`;

        const start: string | null = exp.start_date ?? null;
        const readout = analyzeTest(rows, {
          metric: exp.primary_metric,
          days: exp.days,
          startDate: start,
          maxSpendUsd: exp.max_spend_usd === null ? null : Number(exp.max_spend_usd),
        });
        await tx`
          insert into public.experiment_readouts (org_id, experiment_id, upload_id, verdict, readout)
          values (${orgId}, ${exp.id}, ${uploadId}, ${readout.verdict}, ${tx.json(readout as never)})`;

        const nextStatus = readout.verdict === "too_early" ? "running" : "completed";
        if (exp.status !== nextStatus) await tx`update public.experiments set status = ${nextStatus} where id = ${exp.id}`;
        await tx`
          update public.experiment_uploads
          set status = 'completed', saved_rows = ${rows.length}, completed_at = now()
          where id = ${uploadId}`;
        logger.log("Test results saved", { rows: rows.length, verdict: readout.verdict });
        return { rows: rows.length, verdict: readout.verdict };
      });
    } catch (err) {
      const message = (err instanceof Error ? err.message : "Unknown error").slice(0, 500);
      await withOrg(orgId, (tx) => tx`
        update public.experiment_uploads set status = 'failed', error = ${message}, completed_at = now()
        where id = ${uploadId} and status <> 'completed'`).catch(() => undefined);
      throw err;
    }
  },
});
