"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Papa from "papaparse";
import { createClient } from "@/lib/supabase/client";
import { uploadWithRetry } from "@/lib/upload-retry";
import {
  IMPORT_FIELDS,
  MAX_FILE_BYTES,
  MAX_IMPORT_ROWS,
  applyColumnMap,
  cleanRow,
  guessColumnMap,
  type ColumnMap,
} from "@/lib/import/fields";
import { buttonClass, inputClass, formatPrice } from "@/lib/ui";
import { startImport } from "./actions";

type Parsed = { file: File; headers: string[]; records: Record<string, string>[] };

export function ImportWizard({ orgId }: { orgId: string }) {
  const router = useRouter();
  const [parsed, setParsed] = useState<Parsed | null>(null);
  const [map, setMap] = useState<ColumnMap>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function onFile(file: File | undefined) {
    setError(null);
    setParsed(null);
    if (!file) return;
    if (file.size > MAX_FILE_BYTES) return setError("That file is over 5 MB. Split it into smaller files.");
    Papa.parse<Record<string, string>>(file, {
      header: true,
      skipEmptyLines: "greedy",
      complete: (res) => {
        const headers = (res.meta.fields ?? []).filter((h) => h.trim() !== "");
        if (headers.length === 0 || res.data.length === 0) {
          return setError("We couldn't find any rows. Is the first line a header row?");
        }
        if (res.data.length > MAX_IMPORT_ROWS) {
          return setError(`That file has ${res.data.length} rows. The limit is ${MAX_IMPORT_ROWS} per import.`);
        }
        setParsed({ file, headers, records: res.data });
        setMap(guessColumnMap(headers));
      },
      error: () => setError("We couldn't read that file. Is it a CSV?"),
    });
  }

  const mapped = useMemo(() => (parsed ? applyColumnMap(parsed.records, map) : []), [parsed, map]);
  const summary = useMemo(() => {
    const cleaned = mapped.map(cleanRow);
    return {
      ok: cleaned.filter((c) => c.ok).length,
      noName: cleaned.filter((c) => !c.ok).length,
      preview: cleaned.slice(0, 5),
    };
  }, [mapped]);

  async function onImport() {
    if (!parsed || !map.name) return;
    setBusy(true);
    setError(null);
    try {
      const supabase = createClient();
      const path = `${orgId}/${crypto.randomUUID()}.csv`;
      const up = await uploadWithRetry(() =>
        supabase.storage.from("imports").upload(path, parsed.file, { contentType: "text/csv", upsert: false }),
      );
      if (!up.ok) throw new Error("Couldn't save your spreadsheet. We tried 3 times. Please wait a minute and try again.");

      const { data, error: insErr } = await supabase
        .from("product_imports")
        .insert({
          org_id: orgId,
          file_name: parsed.file.name.slice(0, 255),
          file_path: path,
          column_map: map,
          rows: mapped,
          total_rows: mapped.length,
        })
        .select("id")
        .single();
      if (insErr || !data) throw new Error("Couldn't start the import. Please try again.");

      const res = await startImport(orgId, data.id);
      router.push(`/app/${orgId}/products/import/${data.id}${res.error ? `?e=${encodeURIComponent(res.error)}` : ""}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
      setBusy(false);
    }
  }

  return (
    <div className="mt-8 space-y-8">
      <section className="rounded-xl border border-current/15 p-5">
        <h2 className="font-medium">1. Choose your spreadsheet</h2>
        <p className="mt-1 text-sm opacity-70">
          A CSV file from Shopify, Amazon or anywhere else. The first row should be column names. Up to {MAX_IMPORT_ROWS} rows.
        </p>
        <input
          aria-label="Product catalog CSV file" type="file"
          accept=".csv,text/csv"
          onChange={(e) => onFile(e.target.files?.[0])}
          className="mt-4 block w-full text-sm file:mr-4 file:rounded-lg file:border-0 file:bg-foreground file:px-4 file:py-2 file:text-background"
        />
      </section>

      {parsed && (
        <section className="rounded-xl border border-current/15 p-5">
          <h2 className="font-medium">2. Match the columns</h2>
          <p className="mt-1 text-sm opacity-70">
            We guessed where each fact lives in &ldquo;{parsed.file.name}&rdquo;. Fix any wrong ones.
          </p>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {IMPORT_FIELDS.map((f) => (
              <label key={f.key} className="text-sm">
                <span className="font-medium">
                  {f.label}
                  {f.required && " *"}
                </span>
                <select
                  value={map[f.key] ?? ""}
                  onChange={(e) => setMap((m) => ({ ...m, [f.key]: e.target.value || undefined }))}
                  className={`${inputClass} mt-1`}
                >
                  <option value="">Don&apos;t import</option>
                  {parsed.headers.map((h) => (
                    <option key={h} value={h}>
                      {h}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
        </section>
      )}

      {parsed && map.name && (
        <section className="rounded-xl border border-current/15 p-5">
          <h2 className="font-medium">3. Check the preview</h2>
          <p className="mt-1 text-sm opacity-70">
            {summary.ok} of {mapped.length} rows look ready.
            {summary.noName > 0 && ` ${summary.noName} have no product name and will be skipped (common for extra variant rows in Shopify files).`}{" "}
            Products whose name already exists are skipped, never overwritten.
          </p>
          <ul className="mt-4 divide-y divide-current/10 rounded-lg border border-current/10 text-sm">
            {summary.preview.map((c, i) => (
              <li key={i} className="px-4 py-3">
                {c.ok ? (
                  <>
                    <span className="font-medium">{c.product.name}</span>
                    <span className="opacity-60">
                      {" "}
                      · {c.product.category ?? "no category"} · {formatPrice(c.product.price_cents)} ·{" "}
                      {c.product.size ?? "no size"} · {c.product.ingredients ? "has ingredients" : "no ingredients"}
                    </span>
                    {c.warnings.map((w) => (
                      <span key={w} className="block text-amber-600">{w}</span>
                    ))}
                  </>
                ) : (
                  <span className="text-amber-600">Row {i + 2}: {c.reason} (will be skipped)</span>
                )}
              </li>
            ))}
          </ul>
          <button onClick={onImport} disabled={busy || summary.ok === 0} className={`${buttonClass} mt-5 w-full`}>
            {busy ? "Sending to the kitchen…" : `Import ${summary.ok} products`}
          </button>
        </section>
      )}

      {parsed && !map.name && (
        <p className="text-sm text-amber-600">Pick which column holds the product name to continue.</p>
      )}
      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}
    </div>
  );
}
