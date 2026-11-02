// Mock brand for a full Meravo test: "Solenne Skin (test)" — a made-up skincare brand, not affiliated with anyone.
// Writes every spreadsheet Meravo ingests that can be faked without real TikTok video IDs.
// Planted "answers" (so we can check Meravo finds them) are listed in EXPECTED below.
import { writeFileSync, mkdirSync } from "node:fs";
import { ordersCsv, adSpendCsv, rng, seedOf } from "../../lib/testkit/kit.ts";

const OUT = process.argv[2] ?? "./out";
mkdirSync(OUT, { recursive: true });
const TODAY = Date.parse("2026-11-02T12:00:00Z");
const DAY = 86_400_000;
const ymd = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const cell = (v: string | number) => { const s = String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const csv = (rows: (string | number)[][]) => rows.map((r) => r.map(cell).join(",")).join("\n") + "\n";
const r = rng(seedOf("solenne-skin-test"));

// ---- Catalogue (name must be contained in Amazon/Shopify titles so sales match by name) ----
type P = { name: string; type: string; price: number; size: string; sku: string; inci: string; desc: string; cost: number;
  amzPrev: number; amzNow: number; dtcPerDay: number; dtcGrowth: number; refundRate: number };
const P: P[] = [
  { name: "Barrier Repair Ceramide Cream", type: "Moisturizer", price: 32, size: "50 ml", sku: "SOL-CER-50", cost: 6.1,
    inci: "Aqua, Glycerin, Caprylic/Capric Triglyceride, Ceramide NP, Ceramide AP, Ceramide EOP, Phytosphingosine, Cholesterol, Sodium Lauroyl Lactylate, Carbomer, Xanthan Gum",
    desc: "<p>Rich but fast-absorbing cream with <strong>three essential ceramides</strong> and cholesterol.</p><ul><li>Fragrance free</li><li>For dry &amp; sensitised skin</li></ul>",
    amzPrev: 610, amzNow: 680, dtcPerDay: 2.2, dtcGrowth: 1.05, refundRate: 0.02 },
  { name: "Niacinamide 10% Clarifying Serum", type: "Serum", price: 24, size: "30 ml", sku: "SOL-NIA-30", cost: 3.4,
    inci: "Aqua, Niacinamide, Zinc PCA, Pentylene Glycol, Tamarindus Indica Seed Gum, Xanthan Gum, Phenoxyethanol",
    desc: "Daily serum with 10% niacinamide and 1% zinc PCA to help reduce the look of pores and excess oil.",
    amzPrev: 240, amzNow: 420, dtcPerDay: 2.8, dtcGrowth: 1.6, refundRate: 0.03 },
  { name: "Mineral SPF 40 Daily Fluid", type: "Sunscreen", price: 29, size: "50 ml", sku: "SOL-SPF-50", cost: 7.9,
    inci: "Zinc Oxide 18%, Aqua, Caprylic/Capric Triglyceride, Glycerin, Polyhydroxystearic Acid, Tocopherol",
    desc: "Lightweight 100% mineral sunscreen. No white cast on most skin tones.",
    amzPrev: 300, amzNow: 210, dtcPerDay: 2.0, dtcGrowth: 0.8, refundRate: 0.14 },
  { name: "Gentle Gel Cleanser", type: "Cleanser", price: 18, size: "150 ml", sku: "SOL-CLN-150", cost: 2.2,
    inci: "Aqua, Sodium Cocoyl Glycinate, Coco-Betaine, Glycerin, Panthenol, Allantoin, Citric Acid",
    desc: "Low-foam, pH-balanced gel cleanser that doesn't strip.",
    amzPrev: 380, amzNow: 395, dtcPerDay: 1.6, dtcGrowth: 1.0, refundRate: 0.01 },
  { name: "Peptide Firming Eye Gel", type: "Eye care", price: 38, size: "15 ml", sku: "SOL-EYE-15", cost: 21.5,
    inci: "Aqua, Glycerin, Palmitoyl Tripeptide-1, Palmitoyl Tetrapeptide-7, Caffeine, Sodium Hyaluronate",
    desc: "Cooling eye gel with peptides and caffeine.",
    amzPrev: 90, amzNow: 85, dtcPerDay: 0.6, dtcGrowth: 1.0, refundRate: 0.04 },
  { name: "Hyaluronic Acid Hydrating Toner", type: "Toner", price: 21, size: "200 ml", sku: "SOL-TON-200", cost: 2.9,
    inci: "Aqua, Glycerin, Sodium Hyaluronate, Panthenol, Betaine, Allantoin",
    desc: "Watery toner with multi-weight hyaluronic acid.",
    amzPrev: 160, amzNow: 175, dtcPerDay: 0, dtcGrowth: 1, refundRate: 0 }, // Amazon only
  { name: "Overnight Retinal Renewal Mask", type: "Treatment", price: 44, size: "50 ml", sku: "SOL-RET-50", cost: 9.0,
    inci: "Aqua, Squalane, Retinal 0.05%, Bakuchiol, Ceramide NP, Tocopherol",
    desc: "New launch: encapsulated retinal for overnight renewal.",
    amzPrev: 0, amzNow: 0, dtcPerDay: 0, dtcGrowth: 1, refundRate: 0 }, // brand-new, no sales anywhere
  { name: "Vitamin C Brightening Drops", type: "Serum", price: 36, size: "30 ml", sku: "SOL-VTC-30", cost: 5.8,
    inci: "Aqua, 3-O-Ethyl Ascorbic Acid, Ferulic Acid, Tocopherol, Glycerin",
    desc: "Stable vitamin C derivative serum.",
    amzPrev: 0, amzNow: 0, dtcPerDay: 1.2, dtcGrowth: 1.3, refundRate: 0.02 }, // website only
];

// ---- 1. Product catalogue (Shopify product export shape) + deliberate edge rows ----
const prodRows: (string | number)[][] = [["Handle", "Title", "Body (HTML)", "Vendor", "Product Type", "Variant SKU", "Variant Price", "Size", "Ingredients", "Status"]];
for (const p of P) prodRows.push([p.sku.toLowerCase(), p.name, p.desc, "Solenne Skin (test)", p.type, p.sku, p.price.toFixed(2), p.size, p.inci, "active"]);
prodRows.push(["sol-ton-200-dup", "Hyaluronic  Acid Hydrating Toner", "Duplicate row (extra space in name)", "Solenne Skin (test)", "Toner", "SOL-TON-200", "21.00", "200 ml", "", "active"]); // → flagged duplicate
prodRows.push(["sol-mist", "", "Row with no title", "Solenne Skin (test)", "Mist", "SOL-MST-100", "16.00", "100 ml", "", "draft"]); // → skipped: no name
prodRows.push(["sol-kit", "Starter Ritual Kit", "Mini sizes of the core 3", "Solenne Skin (test)", "Kit", "SOL-KIT-3", "N/A", "3 x 15 ml", "", "active"]); // → price warning, left blank
writeFileSync(`${OUT}/1-products.csv`, csv(prodRows));

// ---- 2/3. Amazon Business Reports (by child item): previous 30 days, then last 30 days (two uploads → trend) ----
const amazon = (key: "amzPrev" | "amzNow") => {
  const rows: (string | number)[][] = [["(Parent) ASIN", "(Child) ASIN", "Title", "SKU", "Sessions - Total", "Session Percentage - Total", "Page Views - Total", "Units Ordered", "Ordered Product Sales", "Total Order Items"]];
  P.forEach((p, i) => {
    const u = Math.round(p[key] * (0.95 + r() * 0.1));
    if (u === 0) return;
    const sessions = Math.round(u / (0.08 + r() * 0.06));
    rows.push(["B0SOLPAR01", `B0SOL${String(i + 1).padStart(5, "0")}`, `Solenne Skin ${p.name}, ${p.size} - Fragrance Free, Vegan`, p.sku, sessions.toLocaleString("en-US"), "1.2%", Math.round(sessions * 1.4).toLocaleString("en-US"), u, `$${(u * p.price * 0.93).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, u]);
  });
  // A discontinued SKU that isn't in the catalogue → should show as "unmatched", not crash.
  rows.push(["B0SOLPAR01", "B0SOL99999", "Solenne Skin Rose Clay Mask, 75 ml (discontinued)", "SOL-CLY-75", "212", "0.1%", "300", key === "amzNow" ? 9 : 31, key === "amzNow" ? "$198.00" : "$682.00", 9]);
  return csv(rows);
};
writeFileSync(`${OUT}/2-amazon-business-report-PREVIOUS-2026-09-03_to_2026-10-02.csv`, amazon("amzPrev"));
writeFileSync(`${OUT}/3-amazon-business-report-LATEST-2026-10-03_to_2026-11-01.csv`, amazon("amzNow"));

// ---- 4. Shopify orders export, 90 days (real Shopify columns incl. fake shopper fields Meravo must ignore) ----
const sh: (string | number)[][] = [["Name", "Email", "Financial Status", "Fulfillment Status", "Created at", "Lineitem quantity", "Lineitem name", "Lineitem price", "Lineitem sku", "Billing Name", "Shipping Address1", "Cancelled at"]];
let n = 4000;
for (let d = 90; d >= 1; d--) {
  const at = new Date(TODAY - d * DAY).toISOString().slice(0, 10);
  const progress = (90 - d) / 90; // 0 → 1 across the window
  for (const p of P) {
    if (!p.dtcPerDay) continue;
    const rate = p.dtcPerDay * (1 + (p.dtcGrowth - 1) * progress);
    let k = Math.floor(rate) + (r() < rate % 1 ? 1 : 0);
    while (k-- > 0) {
      const order = `#SOL${n++}`;
      const fin = r() < p.refundRate ? "refunded" : r() < 0.02 ? "partially_refunded" : "paid";
      const cancelled = r() < 0.02 ? `${at} 15:10:00 -0400` : "";
      const qty = r() < 0.85 ? 1 : 2;
      sh.push([order, `test-buyer-${n}@example.com`, fin, "fulfilled", `${at} ${10 + Math.floor(r() * 10)}:${String(Math.floor(r() * 60)).padStart(2, "0")}:00 -0400`, qty, `${p.name} - ${p.size}`, p.price.toFixed(2), p.sku, "Test Buyer", "1 Example St", cancelled]);
      // Shopify repeats a blank-line-item row for shipping on some orders → reader must ignore it.
      if (r() < 0.1) sh.push([order, `test-buyer-${n}@example.com`, fin, "fulfilled", "", "", "", "", "", "", "", ""]);
    }
  }
}
writeFileSync(`${OUT}/4-shopify-orders-90-days.csv`, csv(sh));

// ---- 5/6. TikTok Shop orders + TikTok Ads spend, 60 days (same generators as the in-app test kit) ----
const kitProducts = P.filter((p) => p.dtcPerDay || p.amzNow).map((p) => ({ name: p.name, price_cents: p.price * 100, sku: p.sku }));
writeFileSync(`${OUT}/5-tiktok-shop-orders-60-days.csv`, ordersCsv(kitProducts, 60, seedOf("solenne-skin-test"), TODAY));
writeFileSync(`${OUT}/6-tiktok-ads-spend-60-days.csv`, adSpendCsv(60, seedOf("solenne-skin-test"), TODAY));

// ---- Unit costs to type into Economics (CSV import has no cost column) ----
writeFileSync(`${OUT}/0-unit-costs-to-enter.csv`, csv([["Product", "Unit cost (USD)"], ...P.map((p) => [p.name, p.cost.toFixed(2)])]));

export const EXPECTED = P;
console.log(`wrote files to ${OUT} (period end ${ymd(TODAY - DAY)})`);
