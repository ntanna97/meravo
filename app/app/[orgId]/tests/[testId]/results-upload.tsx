"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Papa from "papaparse";
import { createClient } from "@/lib/supabase/client";
import { uploadWithRetry } from "@/lib/upload-retry";
import {
  RESULT_FIELDS,
  MAX_RESULT_FILE_BYTES,
  MAX_RESULT_ROWS,
  guessResultColumns,
  normalizeResults,
  type ResultColumnMap,
} from "@/lib/experiments/results";
import { buttonClass, inputClass } from "@/lib/ui";
import { startResultsImport } from "../actions";

type Parsed = { file: File; headers: string[]; records: Record<string, string>[] };
const fmt = (n: number) => new Intl.NumberFormat("en-US").format(n);

export function ResultsUpload({ orgId, testId, code, neededField }: { orgId: string; testId: string; code: string; neededField: string | null }) {
  const router = useRouter();
  const [parsed, setParsed] = useState<Parsed | null>(null);
  const [map, setMap] = useState<ResultColumnMap>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function onFile(file: File | undefined) {
    setError(null);
    setParsed(null);
    if (!file) return;
    if (file.size > MAX_RESULT_FILE_BYTES) return setError("That file is over 2 MB. Export just this test's ad groups, by day.");
    Papa.parse<Record<string, string>>(file, {
      header: true,
      skipEmptyLines: "greedy",
      complete: (res) => {
        const headers = (res.meta.fields ?? []).filter((h) => h.trim() !== "");
        if (headers.length === 0 || res.data.length === 0) return setError("We couldn't find any rows. Is the first line a header row?");
        if (res.data.length > MAX_RESULT_ROWS) return setError(`That file has ${res.data.length} rows. The limit is ${MAX_RESULT_ROWS}.`);
        setParsed({ file, headers, records: res.data });
        setMap(guessResultColumns(headers));
      },
      error: () => setError("We couldn't read that file. Is it a CSV?"),
    });
  }

  const missingRequired = RESULT_FIELDS.filter((f) => f.required && !map[f.key]).map((f) => f.label);
  const result = useMemo(
    () => (parsed && missingRequired.length === 0 ? normalizeResults(parsed.records, map, code) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [parsed, map, code],
  );
  const totals = useMemo(() => {
    const t = { A: { days: 0, spend: 0, imp: 0 }, B: { days: 0, spend: 0, imp: 0 } };
    for (const r of result?.rows ?? []) {
      t[r.variant].days += 1;
      t[r.variant].spend += r.spend;
      t[r.variant].imp += r.impressions;
    }
    return t;
  }, [result]);

  async function onSave() {
    if (!parsed || !result || result.rows.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      const supabase = createClient();
      const path = `${orgId}/results-${crypto.randomUUID()}.csv`;
      const up = await uploadWithRetry(() => supabase.storage.from("imports").upload(path, parsed.file, { contentType: "text/csv", upsert: false }));
      if (!up.ok) throw new Error("Couldn't save your file. We tried 3 times. Please wait a minute and try again.");
      const { data, error: insErr } = await supabase
        .from("experiment_uploads")
        .insert({
          org_id: orgId, experiment_id: testId, file_name: parsed.file.name.slice(0, 255), file_path: path,
          column_map: map, rows: result.rows, unmatched: result.unmatchedAdGroups,
        })
        .select("id")
        .single();
      if (insErr || !data) throw new Error(insErr?.code === "23514" ? "Approve the test plan before uploading results." : "Couldn't save the upload. Please try again.");
      const res = await startResultsImport(orgId, data.id);
      if (res.error) throw new Error(res.error);
      setParsed(null);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-3 space-y-5 text-sm">
      <div>
        <p className="opacity-70">
          In TikTok Ads Manager, open the campaign, select the ad groups <span className="font-medium">{code}-A</span> and{" "}
          <span className="font-medium">{code}-B</span>, break the report down <span className="font-medium">by day</span>, and export it as CSV.
          {neededField ? ` Make sure it includes the "${neededField}" column.` : ""}
        </p>
        <input
          aria-label="TikTok Ads experiment results CSV file" type="file"
          accept=".csv,text/csv"
          onChange={(e) => onFile(e.target.files?.[0])}
          className="mt-3 block w-full text-sm file:mr-4 file:rounded-lg file:border-0 file:bg-foreground file:px-4 file:py-2 file:text-background"
        />
      </div>

      {parsed && (
        <div>
          <p className="font-medium">Match the columns in &ldquo;{parsed.file.name}&rdquo;</p>
          <div className="mt-2 grid gap-3 sm:grid-cols-2">
            {RESULT_FIELDS.map((f) => (
              <label key={f.key}>
                <span className="font-medium">{f.label}{f.required && " *"}</span>
                <select value={map[f.key] ?? ""} onChange={(e) => setMap((m) => ({ ...m, [f.key]: e.target.value || undefined }))} className={`${inputClass} mt-1`}>
                  <option value="">Not in this file</option>
                  {parsed.headers.map((h) => <option key={h} value={h}>{h}</option>)}
                </select>
              </label>
            ))}
          </div>
        </div>
      )}

      {parsed && missingRequired.length > 0 && <p className="text-amber-600">Pick the column for: {missingRequired.join(", ")}.</p>}

      {result && (
        <div className="rounded-lg border border-current/15 p-4">
          <p className="font-medium">Preview</p>
          <ul className="mt-2 space-y-1">
            {(["A", "B"] as const).map((v) => (
              <li key={v}>
                Version {v}: {totals[v].days} day(s) · ${totals[v].spend.toFixed(2)} spend · {fmt(totals[v].imp)} impressions
              </li>
            ))}
          </ul>
          {result.unmatchedAdGroups.length > 0 && (
            <p className="mt-2 text-amber-700">Left out (name doesn&apos;t include {code}-A or {code}-B): {result.unmatchedAdGroups.join(", ")}</p>
          )}
          {result.skipped.length > 0 && (
            <ul className="mt-2 text-amber-700">
              {result.skipped.slice(0, 5).map((s, i) => <li key={i}>Row {s.row}: {s.reason}</li>)}
              {result.skipped.length > 5 && <li>…and {result.skipped.length - 5} more.</li>}
            </ul>
          )}
          {result.rows.length === 0 ? (
            <p className="mt-2 text-red-600">No rows matched this test. Check the ad group names include {code}-A and {code}-B.</p>
          ) : (
            <button onClick={onSave} disabled={busy} className={`${buttonClass} mt-4`}>
              {busy ? "Saving…" : `Save ${result.rows.length} day-rows and work out the result`}
            </button>
          )}
        </div>
      )}
      {error && <p role="alert" className="text-red-600">{error}</p>}
    </div>
  );
}
