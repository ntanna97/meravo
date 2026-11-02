// Feeds the mock brand files through Meravo's REAL readers (same code the website and kitchen run),
// then ranks SKUs the way SKU priority does, and checks every planted answer.
import { readFileSync } from "node:fs";
import Papa from "papaparse";
import { guessColumnMap, applyColumnMap, cleanRow, productKey } from "../../lib/import/fields.ts";
import { guessSkuColumns, normalizeAmazon, normalizeShopify, validSkuSales, matchSkuProduct } from "../../lib/sku/imports.ts";
import { guessColumns, normalizeOrders, normalizeAds, validOrderLines, validAdDays, matchProduct } from "../../lib/commerce/imports.ts";
import { rankSkus, pilot, type RankSales } from "../../lib/sku/rank.ts";
import { detectKind, amazonPeriod } from "../../lib/data/detect.ts";
import { readdirSync } from "node:fs";

const DIR = process.argv[2] ?? "./out";
const read = (f: string) => Papa.parse<Record<string, string>>(readFileSync(`${DIR}/${f}`, "utf8"), { header: true, skipEmptyLines: true });
const results: { area: string; check: string; ok: boolean; detail: string }[] = [];
const check = (area: string, name: string, ok: boolean, detail = "") => results.push({ area, check: name, ok, detail });

// ---------- 0. One-page upload: every file recognised, dates filled in ----------
const EXPECT: Record<string, string> = { "1-": "products", "2-": "amazon_sales", "3-": "amazon_sales", "4-": "dtc_sales", "5-": "shop_orders", "6-": "ad_spend" };
for (const f of readdirSync(DIR).filter((x) => x.endsWith(".csv"))) {
  const x = read(f);
  const got = detectKind(x.meta.fields ?? [], x.data.slice(0, 50))?.kind ?? "not recognised";
  check("One-page upload", `${f} recognised as ${EXPECT[f.slice(0, 2)]}`, got === EXPECT[f.slice(0, 2)], got);
}
const ap = amazonPeriod("3-amazon-business-report-LATEST-2026-10-03_to_2026-11-01.csv", "2026-11-02");
check("One-page upload", "Amazon dates read from the file name", ap.start === "2026-10-03" && ap.end === "2026-11-01" && ap.source === "file name", JSON.stringify(ap));

// ---------- 1. Product import ----------
const pf = read("1-products.csv");
const map = guessColumnMap(pf.meta.fields ?? []);
check("Product import", "Columns auto-matched (name, category, price, size, ingredients, description)", ["name", "category", "price", "size", "ingredients", "description", "cost"].every((k) => map[k as keyof typeof map]), JSON.stringify(map));
const seen = new Set<string>();
const added: { id: string; name: string; price_cents: number | null; unit_cost_cents: number | null; description: string | null }[] = [];
const skipped: string[] = []; const warnings: string[] = [];
applyColumnMap(pf.data, map).forEach((row, i) => {
  const c = cleanRow(row);
  if (!c.ok) return skipped.push(`row ${i + 2}: ${c.reason}`);
  if (seen.has(productKey(c.product.name))) return skipped.push(`row ${i + 2}: duplicate "${c.product.name}"`);
  seen.add(productKey(c.product.name));
  warnings.push(...c.warnings);
  added.push({ id: `p${added.length + 1}`, ...c.product });
});
check("Product import", "9 products added", added.length === 9, `${added.length} added`);
check("Product import", "Blank-name row skipped", skipped.some((s) => /No product name/.test(s)), skipped.join("; "));
check("Product import", "Duplicate (extra-space) toner flagged, not overwritten", skipped.some((s) => /duplicate/.test(s)));
check("Product import", "\"N/A\" price → warning, left blank", warnings.some((w) => /N\/A/.test(w)) && added.find((p) => p.name === "Starter Ritual Kit")?.price_cents === null);
check("Product import", "HTML stripped from description", !/[<>]/.test(added[0].description ?? "") && /&/.test(added[0].description ?? ""), added[0].description ?? "");

// ---------- 2. Amazon reports (two periods) ----------
const amz = (f: string, start: string, end: string) => { const x = read(f); const m = guessSkuColumns(x.meta.fields ?? [], "amazon"); return { m, ...normalizeAmazon(x.data, m, { start, end }) }; };
const aPrev = amz("2-amazon-business-report-PREVIOUS-2026-09-03_to_2026-10-02.csv", "2026-09-03", "2026-10-02");
const aNow = amz("3-amazon-business-report-LATEST-2026-10-03_to_2026-11-01.csv", "2026-10-03", "2026-11-01");
check("SKU priority · Amazon", "Columns auto-matched", ["asin", "sku", "title", "units", "sales", "sessions"].every((k) => aNow.m[k]), JSON.stringify(aNow.m));
check("SKU priority · Amazon", "All rows read, none skipped", aNow.skipped.length === 0 && aPrev.skipped.length === 0 && aNow.rows.length === 7, `${aNow.rows.length} rows, ${aNow.skipped.length} skipped`);
check("SKU priority · Amazon", "Comma'd sessions (\"4,812\") read as numbers", aNow.rows.every((r) => r.sessions !== null && r.sessions > 0));
check("SKU priority · Amazon", "Kitchen re-check keeps every row", validSkuSales(aNow.rows).length === aNow.rows.length);
const unmatchedAmz = aNow.rows.filter((r) => !matchSkuProduct(r, added));
check("SKU priority · Amazon", "Only the discontinued clay mask is unmatched", unmatchedAmz.length === 1 && /Clay Mask/.test(unmatchedAmz[0].product_name), unmatchedAmz.map((r) => r.product_name).join("; "));

// ---------- 3. Shopify orders ----------
const sf = read("4-shopify-orders-90-days.csv");
const sm = guessSkuColumns(sf.meta.fields ?? [], "dtc");
const s = normalizeShopify(sf.data, sm);
check("SKU priority · Website", "Columns auto-matched (incl. cancelled + financial)", ["created", "name", "sku", "quantity", "price", "financial", "cancelled"].every((k) => sm[k]), JSON.stringify(sm));
check("SKU priority · Website", "No rows skipped (blank shipping rows ignored silently)", s.skipped.length === 0, JSON.stringify(s.skipped.slice(0, 3)));
check("SKU priority · Website", "Shopper columns never read", !Object.values(sm).some((c) => /email|billing|address/i.test(String(c))));
check("SKU priority · Website", "Monthly rows, all matched to products", s.rows.length > 0 && s.rows.every((r) => matchSkuProduct(r, added)), `${s.rows.length} product-month rows`);

// ---------- 4. TikTok Shop orders + Ads spend (Economics) ----------
const of = read("5-tiktok-shop-orders-60-days.csv");
const o = normalizeOrders(of.data, guessColumns(of.meta.fields ?? [], "shop_orders"));
check("Economics · orders", "All order lines read", o.skipped.length === 0 && validOrderLines(o.lines).length === o.lines.length, `${o.lines.length} lines`);
check("Economics · orders", "Every line matches a product", o.lines.every((l) => matchProduct(l.product_name, added)));
check("Economics · orders", "Cancelled orders recognised", o.lines.some((l) => l.status === "cancelled"));
const af = read("6-tiktok-ads-spend-60-days.csv");
const a = normalizeAds(af.data, guessColumns(af.meta.fields ?? [], "ad_spend"));
check("Economics · ad spend", "120 campaign-days read", a.skipped.length === 0 && validAdDays(a.days).length === 120, `${a.days.length} days`);

// ---------- 5. SKU ranking with planted answers ----------
const products = added.map((p) => ({ id: p.id, name: p.name, price_cents: p.price_cents, unit_cost_cents: p.unit_cost_cents, verified_claims: 1, facts_percent: 100 }));
check("Product import", "Unit costs read from \"Cost per item\" (nothing typed by hand)", products.filter((p) => p.unit_cost_cents !== null).length === 8);
const toRank = (rows: typeof aNow.rows, rank: number): RankSales[] => rows.map((r) => ({ product_id: matchSkuProduct(r, added), channel: r.channel, period_start: r.period_start, period_end: r.period_end, units: r.units, sales: r.sales, returns: r.returns, upload_rank: rank }));
const ranked = rankSkus(products, [...toRank(aNow.rows, 0), ...toRank(aPrev.rows, 1), ...toRank(s.rows, 0)], null);
const by = (n: string) => ranked.find((x) => x.name === n)!;
const top3 = pilot(ranked).map((x) => x.name);
check("SKU ranking", "Ceramide Cream (top Amazon seller, good margin) is in the top-3 pilot", top3.includes("Barrier Repair Ceramide Cream"), top3.join(" › "));
check("SKU ranking", "Niacinamide Serum shows growth (+~75% on Amazon)", (by("Niacinamide 10% Clarifying Serum").trend ?? 0) > 0.4, String(by("Niacinamide 10% Clarifying Serum").trend));
check("SKU ranking", "SPF Fluid flagged: slowing", (by("Mineral SPF 40 Daily Fluid").trend ?? 0) < 0, String(by("Mineral SPF 40 Daily Fluid").trend));
check("SKU ranking", "SPF Fluid flagged: high website return rate", by("Mineral SPF 40 Daily Fluid").blockers.some((b) => /return rate/i.test(b)), by("Mineral SPF 40 Daily Fluid").blockers.join("; "));
check("SKU ranking", "Eye Gel flagged: thin margin", by("Peptide Firming Eye Gel").blockers.some((b) => /margin/i.test(b)), String(by("Peptide Firming Eye Gel").margin));
check("SKU ranking", "Retinal Mask (no sales) still listed, ranked after proven sellers", ranked.indexOf(by("Overnight Retinal Renewal Mask")) >= ranked.filter((x) => x.monthly_sales > 0).length);
check("SKU ranking", "Toner counts Amazon only; Vitamin C counts website only", by("Hyaluronic Acid Hydrating Toner").channels.join() === "amazon" && by("Vitamin C Brightening Drops").channels.join() === "dtc");

// ---------- Report ----------
const pass = results.filter((x) => x.ok).length;
for (const x of results) console.log(`${x.ok ? "PASS" : "FAIL"}  [${x.area}] ${x.check}${x.ok ? "" : `  ← ${x.detail}`}`);
console.log(`\n${pass}/${results.length} passed\n\nRANKING:`);
ranked.forEach((x, i) => console.log(`${i + 1}. ${x.name} — score ${x.score}, ~${x.monthly_units} units/mo ($${Math.round(x.monthly_sales)}), margin ${x.margin === null ? "?" : Math.round(x.margin * 100) + "%"}, trend ${x.trend === null ? "–" : Math.round(x.trend * 100) + "%"}${x.blockers.length ? " | ⚠ " + x.blockers.join("; ") : ""}`));
import("node:fs").then((fs) => fs.writeFileSync(`${DIR}/../results.json`, JSON.stringify({ results, ranked }, null, 2)));
process.exitCode = pass === results.length ? 0 : 1;
