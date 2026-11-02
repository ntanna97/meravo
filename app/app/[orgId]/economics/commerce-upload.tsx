"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Papa from "papaparse";
import { createClient } from "@/lib/supabase/client";
import { uploadWithRetry } from "@/lib/upload-retry";
import {
  AD_FIELDS, MAX_COMMERCE_FILE_BYTES, MAX_COMMERCE_ROWS, ORDER_FIELDS, guessColumns, normalizeAds, normalizeOrders,
  type ColumnMap, type Kind,
} from "@/lib/commerce/imports";
import { VIDEO_FIELDS, guessVideoColumns, normalizeVideos } from "@/lib/briefs/videos";
import { AMAZON_FIELDS, DTC_FIELDS, guessSkuColumns, normalizeAmazon, normalizeShopify } from "@/lib/sku/imports";

type UploadKind = Kind | "shop_videos" | "amazon_sales" | "dtc_sales";
const KIND_LABEL: Record<UploadKind, string> = {
  shop_orders: "TikTok Shop orders",
  ad_spend: "TikTok Ads spend",
  shop_videos: "TikTok Shop video performance",
  amazon_sales: "Amazon sales (Business Report)",
  dtc_sales: "Website sales (Shopify orders)",
};
import { buttonClass, inputClass } from "@/lib/ui";
import { startCommerceImport } from "./actions";

type Parsed = { file: File; headers: string[]; records: Record<string, string>[] };
const money = (n: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(n);

export function CommerceUpload({ orgId, kinds = ["shop_orders", "ad_spend"] }: { orgId: string; kinds?: UploadKind[] }) {
  const router = useRouter();
  const [kind, setKind] = useState<UploadKind>(kinds[0]);
  const [parsed, setParsed] = useState<Parsed | null>(null);
  const [map, setMap] = useState<ColumnMap>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [period, setPeriod] = useState({ start: "", end: "" });
  const fields: readonly { key: string; label: string; required: boolean }[] =
    kind === "shop_orders" ? ORDER_FIELDS : kind === "shop_videos" ? VIDEO_FIELDS : kind === "amazon_sales" ? AMAZON_FIELDS : kind === "dtc_sales" ? DTC_FIELDS : AD_FIELDS;

  function onFile(file: File | undefined) {
    setError(null);
    setParsed(null);
    if (!file) return;
    if (file.size > MAX_COMMERCE_FILE_BYTES) return setError("That file is over 10 MB. Export a shorter date range.");
    Papa.parse<Record<string, string>>(file, {
      header: true,
      skipEmptyLines: "greedy",
      complete: (res) => {
        const headers = (res.meta.fields ?? []).filter((h) => h.trim() !== "");
        if (!headers.length || !res.data.length) return setError("We couldn't find any rows. Is the first line a header row?");
        if (res.data.length > MAX_COMMERCE_ROWS) return setError(`That file has ${res.data.length} rows. The limit is ${MAX_COMMERCE_ROWS}. Export a shorter date range.`);
        setParsed({ file, headers, records: res.data });
        setMap(kind === "shop_videos" ? (guessVideoColumns(headers) as ColumnMap)
          : kind === "amazon_sales" ? (guessSkuColumns(headers, "amazon") as ColumnMap)
          : kind === "dtc_sales" ? (guessSkuColumns(headers, "dtc") as ColumnMap)
          : guessColumns(headers, kind));
      },
      error: () => setError("We couldn't read that file. Is it a CSV?"),
    });
  }

  const missing = fields.filter((f) => f.required && !map[f.key]).map((f) => f.label);
  const result = useMemo(() => {
    if (!parsed || missing.length) return null;
    if (kind === "shop_orders") {
      const o = normalizeOrders(parsed.records, map);
      const live = o.lines.filter((l) => l.status !== "cancelled");
      return {
        rows: o.lines as unknown[], skipped: o.skipped,
        summary: `${new Set(o.lines.map((l) => l.order_ref)).size} orders · ${live.reduce((s, l) => s + l.quantity, 0)} units · ${money(live.reduce((s, l) => s + l.net_sales, 0))} sales (cancelled orders left out)`,
        range: o.lines.length ? `${o.lines.reduce((a, l) => (l.order_date < a ? l.order_date : a), "9999")} to ${o.lines.reduce((a, l) => (l.order_date > a ? l.order_date : a), "0000")}` : "",
      };
    }
    if (kind === "shop_videos") {
      const v = normalizeVideos(parsed.records, map);
      const views = v.videos.reduce((s, x) => s + x.views, 0);
      const gmv = v.videos.reduce((s, x) => s + x.gmv, 0);
      const days = v.videos.map((x) => x.posted_on).filter((d): d is string => !!d).sort();
      return {
        rows: v.videos as unknown[], skipped: v.skipped,
        summary: `${v.videos.length} videos · ${views.toLocaleString("en-US")} views · ${money(gmv)} sales${views ? ` · ${money((gmv / views) * 1000)} per 1,000 views` : ""}`,
        range: days.length ? `posted ${days[0]} to ${days[days.length - 1]}` : "",
      };
    }
    if (kind === "amazon_sales" || kind === "dtc_sales") {
      const out = kind === "amazon_sales" ? normalizeAmazon(parsed.records, map, period) : normalizeShopify(parsed.records, map);
      const units = out.rows.reduce((t, r) => t + r.units, 0);
      const starts = out.rows.map((r) => r.period_start).sort();
      const ends = out.rows.map((r) => r.period_end).sort();
      return {
        rows: out.rows as unknown[], skipped: out.skipped,
        summary: `${new Set(out.rows.map((r) => (r.sku ?? r.asin ?? r.product_name).toLowerCase())).size} SKUs · ${units.toLocaleString("en-US")} units · ${money(out.rows.reduce((t, r) => t + r.sales, 0))} sales`,
        range: starts.length ? `${starts[0]} to ${ends[ends.length - 1]}` : "",
      };
    }
    const a = normalizeAds(parsed.records, map);
    return {
      rows: a.days as unknown[], skipped: a.skipped,
      summary: `${a.days.length} campaign-days · ${money(a.days.reduce((s, d) => s + d.spend, 0))} spend`,
      range: a.days.length ? `${a.days[0].day} to ${a.days[a.days.length - 1].day}` : "",
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [parsed, map, kind, period]);

  async function onSave() {
    if (!parsed || !result || !result.rows.length) return;
    setBusy(true);
    setError(null);
    try {
      const supabase = createClient();
      let path: string | null = null;
      // Ad reports hold no personal data, so we keep the original. Order exports do, so we never store them.
      if (kind === "ad_spend") {
        const filePath = `${orgId}/ads-${crypto.randomUUID()}.csv`;
        path = filePath;
        const up = await uploadWithRetry(() => supabase.storage.from("imports").upload(filePath, parsed.file, { contentType: "text/csv", upsert: false }));
        if (!up.ok) throw new Error("Couldn't save your file. We tried 3 times. Please wait a minute and try again.");
      }
      const { data, error: insErr } = await supabase
        .from("commerce_uploads")
        .insert({ org_id: orgId, kind, file_name: parsed.file.name.slice(0, 255), file_path: path, column_map: map, rows: result.rows })
        .select("id")
        .single();
      if (insErr || !data) throw new Error("Couldn't save the upload. Please try again.");
      const res = await startCommerceImport(orgId, data.id);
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
    <div className="space-y-4 text-sm">
      <div className="flex flex-wrap gap-2">
        {kinds.map((k) => (
          <button key={k} type="button" onClick={() => { setKind(k); setParsed(null); setError(null); }}
            className={`rounded-lg border px-3 py-2 ${kind === k ? "border-current font-semibold" : "border-current/20 opacity-70"}`}>
            {KIND_LABEL[k]}
          </button>
        ))}
      </div>
      <p className="opacity-70">
        {kind === "shop_orders"
          ? "Seller Center → Orders → Export (CSV). Only the order number, date, status, product, quantity and money columns are read. Shoppers' names, phones and addresses never leave your browser, and the file itself isn't stored."
          : kind === "amazon_sales"
            ? "Seller Central → Reports → Business Reports → Detail Page Sales and Traffic by Child Item → pick a date range (30–90 days) → Download (CSV). Then enter the same dates below."
          : kind === "dtc_sales"
            ? "Shopify admin → Orders → Export → pick a date range (the last 3–6 months) → CSV for Excel. Only the date, product, SKU, quantity, price and status columns are read; shoppers' names, emails and addresses never leave your browser, and the file isn't stored."
          : kind === "shop_videos"
            ? "Seller Center → Analytics → video performance (your own and affiliate videos) → Export (CSV). Each row is a video with its views, orders and sales. Export the last 30–90 days."
            : "Ads Manager → Campaigns → pick a date range → break down by day → Export (CSV)."}
      </p>
      {kind === "amazon_sales" && (
        <div className="flex flex-wrap items-end gap-3">
          <label>
            <span className="font-medium">Report start date *</span>
            <input type="date" value={period.start} onChange={(e) => setPeriod((p) => ({ ...p, start: e.target.value }))} className={`${inputClass} mt-1`} />
          </label>
          <label>
            <span className="font-medium">Report end date *</span>
            <input type="date" value={period.end} onChange={(e) => setPeriod((p) => ({ ...p, end: e.target.value }))} className={`${inputClass} mt-1`} />
          </label>
        </div>
      )}
      <input aria-label="CSV export file" type="file" accept=".csv,text/csv" onChange={(e) => onFile(e.target.files?.[0])}
        className="block w-full text-sm file:mr-4 file:rounded-lg file:border-0 file:bg-foreground file:px-4 file:py-2 file:text-background" />

      {parsed && (
        <div className="grid gap-3 sm:grid-cols-2">
          {fields.map((f) => (
            <label key={f.key}>
              <span className="font-medium">{f.label}{f.required && " *"}</span>
              <select value={map[f.key] ?? ""} onChange={(e) => setMap((m) => ({ ...m, [f.key]: e.target.value || undefined }))} className={`${inputClass} mt-1`}>
                <option value="">Not in this file</option>
                {parsed.headers.map((h) => <option key={h} value={h}>{h}</option>)}
              </select>
            </label>
          ))}
        </div>
      )}
      {parsed && missing.length > 0 && <p className="text-amber-600">Pick the column for: {missing.join(", ")}.</p>}
      {result && (
        <div className="rounded-lg border border-current/15 p-4">
          <p className="font-medium">Preview: {result.summary}</p>
          {result.range && <p className="opacity-70">Dates: {result.range}</p>}
          {result.skipped.length > 0 && (
            <ul className="mt-2 text-amber-700">
              {result.skipped.slice(0, 5).map((s, i) => <li key={i}>Row {s.row}: {s.reason}</li>)}
              {result.skipped.length > 5 && <li>…and {result.skipped.length - 5} more skipped.</li>}
            </ul>
          )}
          <button onClick={onSave} disabled={busy || !result.rows.length} className={`${buttonClass} mt-3`}>
            {busy ? "Saving…" : `Save ${result.rows.length} rows`}
          </button>
          <p className="mt-2 text-xs opacity-60">{kind === "amazon_sales" || kind === "dtc_sales" ? "SKU priority uses your newest upload for each channel, so upload the full period each time." : "Uploading overlapping dates is fine: the newest upload wins for each order and each campaign-day."}</p>
        </div>
      )}
      {error && <p role="alert" className="text-red-600">{error}</p>}
    </div>
  );
}
