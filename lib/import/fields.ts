// Shared rules for spreadsheet imports: used by the browser (column matching,
// preview) and by the kitchen (final cleaning). Keep both sides in sync.

export const IMPORT_FIELDS = [
  { key: "name", label: "Product name", required: true },
  { key: "category", label: "Category", required: false },
  { key: "price", label: "Price (USD)", required: false },
  { key: "size", label: "Size", required: false },
  { key: "ingredients", label: "Ingredients", required: false },
  { key: "description", label: "Description", required: false },
  { key: "cost", label: "Unit cost (USD)", required: false },
] as const;

export type ImportFieldKey = (typeof IMPORT_FIELDS)[number]["key"];
export type ColumnMap = Partial<Record<ImportFieldKey, string>>; // field -> CSV header
export type MappedRow = Partial<Record<ImportFieldKey, string>>;

export const MAX_IMPORT_ROWS = 2000;
export const MAX_FILE_BYTES = 5 * 1024 * 1024;

// Header names seen in Shopify, Amazon and generic exports, best match first.
const HINTS: Record<ImportFieldKey, string[]> = {
  name: ["title", "productname", "name", "itemname", "producttitle", "product"],
  category: ["producttype", "type", "category", "productcategory", "producttypecategory"],
  price: ["variantprice", "price", "standardprice", "yourprice", "retailprice", "msrp", "listprice"],
  size: ["size", "volume", "netcontent", "netcontents", "netwt", "netweight", "capacity", "itemvolume"],
  ingredients: ["ingredients", "inci", "inciingredients", "fullingredients"],
  description: ["bodyhtml", "description", "productdescription", "body", "itemdescription"],
  cost: ["costperitem", "unitcost", "variantcost", "cogs", "costprice", "productcost", "cost"],
};

const norm = (h: string) => h.toLowerCase().replace(/[^a-z0-9]/g, "");

/** Guess which CSV column feeds each Meravo field. Each column is used at most once. */
export function guessColumnMap(headers: string[]): ColumnMap {
  const map: ColumnMap = {};
  const used = new Set<string>();
  const normed = headers.map((h) => ({ h, n: norm(h) }));
  for (const f of IMPORT_FIELDS) {
    const hints = HINTS[f.key];
    const exact = hints.map((x) => normed.find((c) => c.n === x && !used.has(c.h))).find(Boolean);
    const partial =
      exact ?? hints.map((x) => normed.find((c) => c.n.includes(x) && !used.has(c.h))).find(Boolean);
    if (partial) {
      map[f.key] = partial.h;
      used.add(partial.h);
    }
  }
  return map;
}

export function applyColumnMap(records: Record<string, string>[], map: ColumnMap): MappedRow[] {
  return records.map((r) => {
    const out: MappedRow = {};
    for (const f of IMPORT_FIELDS) {
      const col = map[f.key];
      if (col && r[col] !== undefined) out[f.key] = String(r[col]);
    }
    return out;
  });
}

const LIMITS = { name: 200, category: 100, size: 100, ingredients: 10000, description: 10000 };

function clean(v: string | undefined, max: number): string | null {
  if (v === undefined || v === null) return null;
  const t = String(v).replace(/\s+/g, " ").trim();
  return t === "" ? null : t.slice(0, max);
}

function stripHtml(v: string | undefined): string | undefined {
  if (!v) return v;
  return v
    .replace(/<(br|\/p|\/li|\/div)\s*\/?>/gi, " ")
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"');
}

/** "$1,299.50" -> 129950. Returns undefined when present but unreadable. */
export function parsePriceCents(v: string | undefined): number | null | undefined {
  if (v === undefined || v.trim() === "") return null;
  const s = v.replace(/[$\s]|USD/gi, "").replace(/,(?=\d{3}\b)/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return undefined;
  return Math.round(parseFloat(s) * 100);
}

export type CleanResult =
  | {
      ok: true;
      product: {
        name: string;
        category: string | null;
        price_cents: number | null;
        size: string | null;
        ingredients: string | null;
        description: string | null;
        unit_cost_cents: number | null;
      };
      warnings: string[];
    }
  | { ok: false; reason: string };

export function cleanRow(row: MappedRow): CleanResult {
  const name = clean(row.name, LIMITS.name);
  if (!name) return { ok: false, reason: "No product name" };
  const warnings: string[] = [];
  let price = parsePriceCents(row.price);
  if (price === undefined) {
    warnings.push(`Price "${row.price}" not understood, left blank`);
    price = null;
  }
  let cost = parsePriceCents(row.cost);
  if (cost === undefined) {
    warnings.push(`Unit cost "${row.cost}" not understood, left blank`);
    cost = null;
  }
  return {
    ok: true,
    product: {
      name,
      category: clean(row.category, LIMITS.category),
      price_cents: price,
      size: clean(row.size, LIMITS.size),
      ingredients: clean(row.ingredients, LIMITS.ingredients),
      description: clean(stripHtml(row.description), LIMITS.description),
      unit_cost_cents: cost,
    },
    warnings,
  };
}

export const productKey = (name: string) => name.toLowerCase().replace(/\s+/g, " ").trim();
