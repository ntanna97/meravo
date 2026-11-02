import { logger, task } from "@trigger.dev/sdk";
import { withOrg } from "../../lib/db/worker";
import { cleanRow, productKey, type MappedRow } from "../../lib/import/fields";

type Payload = { importId: string; orgId: string };
type Skip = { row: number; name: string | null; reason: string };

// Imports a brand's spreadsheet rows into products.
// - Runs as the one-brand-only kitchen key (withOrg), so it can only touch this brand.
// - One import at a time per brand (concurrency perKey: 1, keyed by orgId when triggered).
// - All-or-nothing: everything happens in one transaction, so a crash leaves no half-import.
// - Never overwrites: a name that already exists (or repeats in the file) is skipped and reported.
export const importProducts = task({
  id: "import-products",
  maxDuration: 300,
  concurrency: { perKey: 1 },
  retry: { maxAttempts: 2 },
  run: async ({ importId, orgId }: Payload, { ctx }) => {
    try {
      return await withOrg(orgId, async (tx) => {
        const [imp] = await tx`
          select id, status, rows from public.product_imports
          where id = ${importId} for update`;
        if (!imp) throw new Error("Import not found for this brand");
        if (imp.status === "completed") return { alreadyDone: true };

        await tx`update public.product_imports
                 set status = 'running', run_id = ${ctx.run.id}, error = null
                 where id = ${importId}`;

        const existing = await tx`select id, name from public.products`;
        const seen = new Set(existing.map((r) => productKey(r.name as string)));
        const existingByKey = new Map(existing.map((r) => [productKey(r.name as string), r.id as string]));
        const fills: { key: string; unit_cost_cents: number | null; price_cents: number | null }[] = [];
        const rows = imp.rows as MappedRow[];
        const toInsert: Record<string, unknown>[] = [];
        const skipped: Skip[] = [];

        rows.forEach((raw, i) => {
          const rowNumber = i + 2; // spreadsheet row (row 1 is the header)
          const res = cleanRow(raw);
          if (!res.ok) return skipped.push({ row: rowNumber, name: null, reason: res.reason });
          const key = productKey(res.product.name);
          if (seen.has(key)) {
            // Never overwrite, but fill in a cost or price the existing product is still missing.
            if (existingByKey.has(key) && (res.product.unit_cost_cents !== null || res.product.price_cents !== null)) fills.push({ key, ...res.product });
            return skipped.push({ row: rowNumber, name: res.product.name, reason: "Already exists (not overwritten; any missing cost or price filled in)" });
          }
          seen.add(key);
          for (const w of res.warnings) skipped.push({ row: rowNumber, name: res.product.name, reason: `Added, but: ${w}` });
          toInsert.push({ org_id: orgId, ...res.product });
        });

        for (let i = 0; i < toInsert.length; i += 200) {
          const chunk = toInsert.slice(i, i + 200);
          await tx`insert into public.products ${tx(
            chunk,
            "org_id", "name", "category", "price_cents", "size", "ingredients", "description", "unit_cost_cents",
          )}`;
        }
        for (const f of fills) {
          await tx`update public.products
                   set unit_cost_cents = coalesce(unit_cost_cents, ${f.unit_cost_cents}),
                       price_cents = coalesce(price_cents, ${f.price_cents})
                   where id = ${existingByKey.get(f.key)!}`;
        }

        const realSkips = skipped.filter((s) => !s.reason.startsWith("Added, but"));
        await tx`update public.product_imports
                 set status = 'completed',
                     added_count = ${toInsert.length},
                     skipped_count = ${realSkips.length},
                     skipped = ${tx.json(skipped)},
                     completed_at = now()
                 where id = ${importId}`;

        logger.log("Import finished", { added: toInsert.length, skipped: realSkips.length });
        return { added: toInsert.length, skipped: realSkips.length };
      });
    } catch (err) {
      const message = err instanceof Error ? err.message.slice(0, 500) : "Unknown error";
      await withOrg(orgId, (tx) =>
        tx`update public.product_imports set status = 'failed', error = ${message}
           where id = ${importId} and status <> 'completed'`,
      ).catch(() => undefined);
      throw err;
    }
  },
});
