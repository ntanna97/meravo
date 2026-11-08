"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Papa from "papaparse";
import { createClient } from "@/lib/supabase/client";
import { uploadWithRetry } from "@/lib/upload-retry";
import { buttonClass, inputClass } from "@/lib/ui";
import { DATA_KINDS, amazonPeriod, detectAny, detectKind, importOrder, testCodes, type DataKind } from "@/lib/data/detect";
import { FEEDS, feedById, feedRows, mapHeaders } from "@/lib/skills/feeds";
import { saveFeedUpload } from "../skills/actions";
import { MAX_FILE_BYTES, MAX_IMPORT_ROWS, applyColumnMap, cleanRow, guessColumnMap } from "@/lib/import/fields";
import { MAX_COMMERCE_FILE_BYTES, MAX_COMMERCE_ROWS, guessColumns, normalizeAds, normalizeOrders } from "@/lib/commerce/imports";
import { guessSkuColumns, normalizeAmazon, normalizeShopify } from "@/lib/sku/imports";
import { guessVideoColumns, normalizeVideos } from "@/lib/briefs/videos";
import { MAX_RESULT_FILE_BYTES, MAX_RESULT_ROWS, guessResultColumns, normalizeResults } from "@/lib/experiments/results";
import { startImport } from "../products/import/actions";
import { startCommerceImport } from "../economics/actions";
import { startResultsImport } from "../tests/actions";

type Test = { id: string; code: string; status: string };
type Status = "ready" | "unknown" | "error" | "waiting" | "saving" | "kitchen" | "done" | "failed";
type Item = {
  id: string; file: File; headers: string[]; records: Record<string, string>[];
  kind: DataKind | null; map: Record<string, string | undefined>;
  /** Set instead of `kind` when the file is one of the ad reports the Skills read. */
  feed?: string;
  rows: unknown[]; summary: string; range: string; skipped: { row: number; reason: string }[]; notes: string[];
  period?: { start: string; end: string; source: string }; testId?: string; status: Status; message?: string;
};

const money = (n: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(n);
const todayNY = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date());
const span = (days: string[]) => { const s = days.filter(Boolean).sort(); return s.length ? `${s[0]} to ${s[s.length - 1]}` : ""; };
const LIMITS: Record<DataKind, { bytes: number; rows: number }> = {
  products: { bytes: MAX_FILE_BYTES, rows: MAX_IMPORT_ROWS },
  test_results: { bytes: MAX_RESULT_FILE_BYTES, rows: MAX_RESULT_ROWS },
  amazon_sales: { bytes: MAX_COMMERCE_FILE_BYTES, rows: MAX_COMMERCE_ROWS },
  dtc_sales: { bytes: MAX_COMMERCE_FILE_BYTES, rows: MAX_COMMERCE_ROWS },
  shop_orders: { bytes: MAX_COMMERCE_FILE_BYTES, rows: MAX_COMMERCE_ROWS },
  ad_spend: { bytes: MAX_COMMERCE_FILE_BYTES, rows: MAX_COMMERCE_ROWS },
  shop_videos: { bytes: MAX_COMMERCE_FILE_BYTES, rows: MAX_COMMERCE_ROWS },
};

/** Read the file as the chosen kind: rows to save, a one-line summary, and anything Meravo filled in. */
function prepare(item: Item, kind: DataKind, tests: Test[], periodOverride?: { start: string; end: string }): Item {
  const base = { ...item, kind, notes: [] as string[], skipped: [] as { row: number; reason: string }[], period: undefined, testId: undefined, message: undefined };
  const lim = LIMITS[kind];
  if (item.file.size > lim.bytes) return { ...base, status: "error", message: `Over ${Math.round(lim.bytes / 1048576)} MB. Export a shorter date range.` };
  if (item.records.length > lim.rows) return { ...base, status: "error", message: `${item.records.length.toLocaleString("en-US")} rows; the limit is ${lim.rows.toLocaleString("en-US")}. Export a shorter date range.` };
  const H = item.headers;
  const detected = detectKind(H, item.records.slice(0, 50));
  const map = detected?.kind === kind ? detected.map
    : kind === "products" ? guessColumnMap(H) : kind === "amazon_sales" ? guessSkuColumns(H, "amazon") : kind === "dtc_sales" ? guessSkuColumns(H, "dtc")
    : kind === "shop_videos" ? guessVideoColumns(H) : kind === "test_results" ? guessResultColumns(H) : guessColumns(H, kind);
  const m = map as Record<string, string | undefined>;
  const ready = (rows: unknown[], summary: string, range: string, skipped: { row: number; reason: string }[], extra: Partial<Item> = {}): Item =>
    ({ ...base, map: m, rows, summary, range, skipped, status: rows.length ? "ready" : "error", message: rows.length ? undefined : "No usable rows found in this file.", ...extra });

  if (kind === "products") {
    if (!m.name) return { ...base, map: m, status: "error", message: "Couldn't find a product name column." };
    const mapped = applyColumnMap(item.records, m);
    const cleaned = mapped.map(cleanRow);
    const ok = cleaned.filter((c) => c.ok).length;
    const withCost = cleaned.filter((c) => c.ok && c.product.unit_cost_cents !== null).length;
    return ready(mapped, `${ok} products${withCost ? ` · ${withCost} with unit costs` : ""}`, "", cleaned.flatMap((c, i) => (c.ok ? [] : [{ row: i + 2, reason: c.reason }])),
      { notes: m.cost ? [`Unit costs read from "${m.cost}"`] : ["No cost column found: add unit costs later on Economics, or upload Shopify's product export (it has \"Cost per item\")"] });
  }
  if (kind === "amazon_sales") {
    const p = periodOverride ? { ...periodOverride, source: "you" } : amazonPeriod(item.file.name, todayNY());
    const o = normalizeAmazon(item.records, m, p);
    const note = p.source === "file name" ? "Dates read from the file name" : p.source === "download date" ? "Amazon's download date is in the file name, so this is the 30 days before it" : p.source === "you" ? "Dates set by you" : "No dates in the file, so Meravo used the last 30 days (Seller Central's usual range)";
    return ready(o.rows, `${o.rows.length} products · ${o.rows.reduce((t, r) => t + r.units, 0).toLocaleString("en-US")} units · ${money(o.rows.reduce((t, r) => t + r.sales, 0))}`, `${p.start} to ${p.end}`, o.skipped, { period: p, notes: [note] });
  }
  if (kind === "dtc_sales") {
    const o = normalizeShopify(item.records, m);
    return ready(o.rows, `${new Set(o.rows.map((r) => (r.sku ?? r.product_name).toLowerCase())).size} products · ${o.rows.reduce((t, r) => t + r.units, 0).toLocaleString("en-US")} units · ${money(o.rows.reduce((t, r) => t + r.sales, 0))}`,
      span([...o.rows.map((r) => r.period_start), ...o.rows.map((r) => r.period_end)]), o.skipped, { notes: ["Only date, product, SKU, quantity, price and status are read"] });
  }
  if (kind === "shop_orders") {
    const o = normalizeOrders(item.records, m);
    const live = o.lines.filter((l) => l.status !== "cancelled");
    return ready(o.lines, `${new Set(o.lines.map((l) => l.order_ref)).size} orders · ${live.reduce((s, l) => s + l.quantity, 0)} units · ${money(live.reduce((s, l) => s + l.net_sales, 0))}`,
      span(o.lines.map((l) => l.order_date)), o.skipped, { notes: ["Shopper details are never read, and the file isn't stored"] });
  }
  if (kind === "ad_spend") {
    const a = normalizeAds(item.records, m);
    return ready(a.days, `${a.days.length} campaign-days · ${money(a.days.reduce((s, d) => s + d.spend, 0))} spend`, span(a.days.map((d) => d.day)), a.skipped);
  }
  if (kind === "shop_videos") {
    const v = normalizeVideos(item.records, m);
    return ready(v.videos, `${v.videos.length} videos · ${v.videos.reduce((s, x) => s + x.views, 0).toLocaleString("en-US")} views · ${money(v.videos.reduce((s, x) => s + x.gmv, 0))}`,
      span(v.videos.map((x) => x.posted_on ?? "")), v.skipped);
  }
  // test_results: find the Meravo test code in the ad group names and match it to one of this brand's tests.
  const codes = testCodes(item.records, m.ad_group);
  const test = tests.find((t) => codes.includes(t.code));
  if (!test) return { ...base, map: m, status: "error", message: codes.length ? `Found ${codes.join(", ")}, but no approved Meravo test has that code.` : "No Meravo test code (MRV-…) in the ad group names." };
  const r = normalizeResults(item.records, m, test.code);
  return ready(r.rows, `${r.rows.length} day-rows for test ${test.code}`, span(r.rows.map((x) => x.day)), r.skipped, { testId: test.id, notes: [`Matched to test ${test.code}`] });
}

/** An ad report for the Skills: check its columns, keep only what the skills read. */
function prepareFeed(item: Item, feedId: string): Item {
  const feed = feedById(feedId)!;
  const base = { ...item, kind: null, feed: feedId, notes: [] as string[], skipped: [] as { row: number; reason: string }[], period: undefined, testId: undefined, message: undefined, summary: "", range: "" };
  const { missing } = mapHeaders(feed, item.headers);
  if (missing.length) return { ...base, status: "error", message: `Missing: ${missing.join(", ")}. Check it's the "${feed.name}" export.` };
  if (item.records.length > 20_000) return { ...base, status: "error", message: `${item.records.length.toLocaleString("en-US")} rows; the limit is 20,000. Export a shorter date range.` };
  const rows = feedRows(feed, item.headers, item.records);
  return { ...base, rows, status: "ready", summary: `${rows.length.toLocaleString("en-US")} rows · ${feed.name} (${feed.platform})`, notes: ["Read by the Skills; nothing personal is in this report"] };
}

async function waitFor(table: "product_imports" | "commerce_uploads" | "experiment_uploads", id: string) {
  const supabase = createClient();
  for (let i = 0; i < 120; i++) {
    const { data } = await supabase.from(table).select("status, error").eq("id", id).maybeSingle();
    if (data?.status === "completed") return { ok: true as const };
    if (data?.status === "failed") return { ok: false as const, error: (data.error as string) ?? "The kitchen couldn't import it." };
    await new Promise((r) => setTimeout(r, 2000));
  }
  return { ok: false as const, error: "Still working after 4 minutes. Check back on this page shortly." };
}

export function DataDrop({ orgId, tests }: { orgId: string; tests: Test[] }) {
  const router = useRouter();
  const [items, setItems] = useState<Item[]>([]);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const set = (id: string, patch: Partial<Item>) => setItems((xs) => xs.map((x) => (x.id === id ? { ...x, ...patch } : x)));

  function addFiles(list: FileList | null) {
    for (const file of Array.from(list ?? [])) {
      const id = crypto.randomUUID();
      Papa.parse<Record<string, string>>(file, {
        header: true, skipEmptyLines: "greedy",
        complete: (res) => {
          const headers = (res.meta.fields ?? []).filter((h) => h.trim() !== "");
          const blank: Item = { id, file, headers, records: res.data, kind: null, map: {}, rows: [], summary: "", range: "", skipped: [], notes: [], status: "unknown" };
          if (!headers.length || !res.data.length) return setItems((xs) => [...xs, { ...blank, status: "error", message: "No rows found. Is the first line a header row?" }]);
          const d = detectAny(headers, res.data.slice(0, 50));
          setItems((xs) => [...xs, !d ? blank : d.type === "feed" ? prepareFeed(blank, d.feed.id) : prepare(blank, d.kind, tests)]);
        },
        error: () => setItems((xs) => [...xs, { id, file, headers: [], records: [], kind: null, map: {}, rows: [], summary: "", range: "", skipped: [], notes: [], status: "error", message: "Couldn't read this file. Is it a CSV?" }]),
      });
    }
  }

  async function importAll() {
    setBusy(true);
    const supabase = createClient();
    const queue = importOrder(items.filter((x) => x.status === "ready" && x.kind).map((x) => ({ ...x, kind: x.kind as DataKind, periodEnd: x.period?.end ?? null })));
    const reports = items.filter((x) => x.status === "ready" && x.feed);
    [...queue, ...reports].forEach((x) => set(x.id, { status: "waiting" }));
    for (const x of queue) {
      set(x.id, { status: "saving", message: undefined });
      try {
        const name = x.file.name.slice(0, 255);
        let table: "product_imports" | "commerce_uploads" | "experiment_uploads";
        let recordId: string;
        const store = async (prefix: string) => {
          const path = `${orgId}/${prefix}${crypto.randomUUID()}.csv`;
          const up = await uploadWithRetry(() => supabase.storage.from("imports").upload(path, x.file, { contentType: "text/csv", upsert: false }));
          if (!up.ok) throw new Error("Couldn't save the file (tried 3 times). Try again in a minute.");
          return path;
        };
        if (x.kind === "products") {
          const path = await store("");
          const { data, error } = await supabase.from("product_imports")
            .insert({ org_id: orgId, file_name: name, file_path: path, column_map: x.map, rows: x.rows, total_rows: x.rows.length }).select("id").single();
          if (error || !data) throw new Error("Couldn't start the import.");
          const res = await startImport(orgId, data.id);
          if (res.error) throw new Error(res.error);
          table = "product_imports"; recordId = data.id;
        } else if (x.kind === "test_results") {
          const path = await store("results-");
          const { data, error } = await supabase.from("experiment_uploads")
            .insert({ org_id: orgId, experiment_id: x.testId, file_name: name, file_path: path, column_map: x.map, rows: x.rows, unmatched: [] }).select("id").single();
          if (error || !data) throw new Error("Couldn't save the test report.");
          const res = await startResultsImport(orgId, data.id);
          if (res.error) throw new Error(res.error);
          table = "experiment_uploads"; recordId = data.id;
        } else {
          // Ad reports hold no personal data, so the original is kept; order exports do, so they never are.
          const path = x.kind === "ad_spend" ? await store("ads-") : null;
          const { data, error } = await supabase.from("commerce_uploads")
            .insert({ org_id: orgId, kind: x.kind, file_name: name, file_path: path, column_map: x.map, rows: x.rows }).select("id").single();
          if (error || !data) throw new Error("Couldn't save the upload.");
          const res = await startCommerceImport(orgId, data.id);
          if (res.error) throw new Error(res.error);
          table = "commerce_uploads"; recordId = data.id;
        }
        set(x.id, { status: "kitchen" });
        // Wait for each file before the next: sales need the products in place, and Amazon goes oldest → newest.
        const done = await waitFor(table, recordId);
        set(x.id, done.ok ? { status: "done" } : { status: "failed", message: done.error });
      } catch (e) {
        set(x.id, { status: "failed", message: e instanceof Error ? e.message : "Something went wrong." });
      }
    }
    // Ad reports for the Skills: saved straight away (no kitchen step).
    for (const x of reports) {
      set(x.id, { status: "saving", message: undefined });
      const out = await saveFeedUpload(orgId, x.feed!, x.file.name.slice(0, 200), x.rows as Record<string, unknown>[]);
      set(x.id, out.error ? { status: "failed", message: out.error } : { status: "done" });
    }
    setBusy(false);
    router.refresh();
  }

  const readyCount = items.filter((x) => x.status === "ready").length;
  const LABEL: Record<Status, string> = { ready: "Ready", unknown: "Not recognised", error: "Can't import", waiting: "Waiting its turn", saving: "Saving…", kitchen: "Importing…", done: "Imported", failed: "Failed" };
  const TONE: Record<Status, string> = { ready: "text-sky-800", unknown: "text-amber-700", error: "text-red-700", waiting: "opacity-60", saving: "opacity-80", kitchen: "opacity-80", done: "text-emerald-700", failed: "text-red-700" };

  return (
    <section className="mt-6 space-y-4 text-sm">
      <div
        role="button" tabIndex={0} aria-label="Choose or drop your CSV files"
        onClick={() => input.current?.click()} onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && input.current?.click()}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); addFiles(e.dataTransfer.files); }}
        className={`cursor-pointer rounded-xl border-2 border-dashed p-8 text-center ${over ? "border-current bg-current/5" : "border-current/25"}`}
      >
        <p className="text-base font-semibold">Drop all your CSV files here</p>
        <p className="mt-1 opacity-70">or click to choose them. Pick as many as you like at once.</p>
        <input ref={input} type="file" multiple accept=".csv,text/csv" className="hidden" onChange={(e) => { addFiles(e.target.files); e.target.value = ""; }} />
      </div>

      {items.length > 0 && (
        <ul className="space-y-3">
          {[...importOrder(items.filter((x) => !x.feed).map((x) => ({ ...x, kind: (x.kind ?? "test_results") as DataKind, periodEnd: x.period?.end ?? null }))), ...items.filter((x) => x.feed)].map((x0) => {
            const x = items.find((i) => i.id === x0.id)!;
            const locked = busy || ["saving", "kitchen", "done", "waiting"].includes(x.status);
            return (
              <li key={x.id} className="rounded-xl border border-current/15 p-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="font-medium">{x.file.name}</p>
                  <p className={`font-medium ${TONE[x.status]}`}>{LABEL[x.status]}</p>
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <span className="opacity-70">This is:</span>
                  <select aria-label={`What ${x.file.name} is`} disabled={locked || !x.headers.length} value={x.feed ? `feed:${x.feed}` : x.kind ?? ""}
                    onChange={(e) => { const v = e.target.value; setItems((xs) => xs.map((i) => (i.id !== x.id ? i : !v ? { ...i, kind: null, feed: undefined, status: "unknown" } : v.startsWith("feed:") ? prepareFeed(i, v.slice(5)) : prepare({ ...i, feed: undefined }, v as DataKind, tests)))); }}
                    className={`${inputClass} w-auto max-w-full py-1`}>
                    <option value="">Not sure</option>
                    <optgroup label="Sales, products and TikTok">
                      {(Object.keys(DATA_KINDS) as DataKind[]).map((k) => <option key={k} value={k}>{DATA_KINDS[k].label}</option>)}
                    </optgroup>
                    <optgroup label="Ad reports for the skills">
                      {FEEDS.map((f) => <option key={f.id} value={`feed:${f.id}`}>{f.name} ({f.platform})</option>)}
                    </optgroup>
                  </select>
                  {(x.kind || x.feed) && x.status !== "unknown" && <span className="text-xs opacity-60">(recognised automatically; change it only if it&apos;s wrong)</span>}
                </div>
                {x.summary && <p className="mt-2">{x.summary}{x.range ? ` · ${x.range}` : ""}</p>}
                {x.notes.map((n) => <p key={n} className="text-xs opacity-70">{n}</p>)}
                {x.kind === "amazon_sales" && x.period && !locked && (
                  <details className="mt-1 text-xs">
                    <summary className="cursor-pointer opacity-70">Different dates?</summary>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {(["start", "end"] as const).map((k) => (
                        <input key={k} type="date" aria-label={`Report ${k} date`} defaultValue={x.period![k]} className={`${inputClass} w-auto py-1`}
                          onChange={(e) => { const p = { start: x.period!.start, end: x.period!.end, [k]: e.target.value }; if (p.start && p.end && p.end >= p.start) setItems((xs) => xs.map((i) => (i.id === x.id ? prepare(i, "amazon_sales", tests, p) : i))); }} />
                      ))}
                    </div>
                  </details>
                )}
                {x.skipped.length > 0 && <p className="mt-1 text-xs text-amber-700">{x.skipped.length} row{x.skipped.length === 1 ? "" : "s"} will be skipped (e.g. row {x.skipped[0].row}: {x.skipped[0].reason})</p>}
                {x.status === "unknown" && <p className="mt-1 text-amber-700">Meravo couldn&apos;t tell what this file is. Pick it above, or check it&apos;s one of the exports listed below.</p>}
                {x.message && <p className="mt-1 text-red-700">{x.message}</p>}
                {!locked && <button type="button" className="mt-2 text-xs underline opacity-70" onClick={() => setItems((xs) => xs.filter((i) => i.id !== x.id))}>Remove</button>}
              </li>
            );
          })}
        </ul>
      )}

      {items.length > 0 && (
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" onClick={importAll} disabled={busy || readyCount === 0} className={buttonClass}>
            {busy ? "Importing… keep this page open" : `Import ${readyCount} file${readyCount === 1 ? "" : "s"}`}
          </button>
          {!busy && items.some((x) => x.status === "done") && <button type="button" className="underline" onClick={() => setItems((xs) => xs.filter((x) => x.status !== "done"))}>Clear finished</button>}
          <p className="text-xs opacity-60">Products go first, then sales, so everything matches up.</p>
        </div>
      )}
    </section>
  );
}
