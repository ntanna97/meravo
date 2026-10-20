// Samples (PRD F6 6.4–6.5): two paths, one status model, strict rules. Pure code, unit-tested.
// The database enforces the same transitions (private.check_sample_event); keep the two in step.

export const PATHS = {
  tiktok_native: "TikTok Shop sample (creator applied in TikTok)",
  gifted: "Gifted product (sent outside TikTok)",
} as const;
export type SamplePath = keyof typeof PATHS;

export const SAMPLE_STATUSES = {
  awaiting_approval: "Awaiting approval",
  approved: "Approved",
  order_created: "Order created",
  processing: "Processing",
  shipped: "Shipped",
  delivered: "Delivered",
  out_of_stock: "Out of stock",
  address_issue: "Address issue",
  delayed: "Shipment delayed",
  lost: "Lost or failed delivery",
  approval_expired: "Approval expired",
  rejected: "Rejected",
  cancelled: "Cancelled",
  duplicate: "Duplicate request",
} as const;
export type SampleStatus = keyof typeof SAMPLE_STATUSES;

export const EXCEPTIONS: SampleStatus[] = ["out_of_stock", "address_issue", "delayed", "lost", "approval_expired"];
export const CLOSED: SampleStatus[] = ["delivered", "rejected", "cancelled", "duplicate", "lost", "approval_expired"];
/** Statuses that count against a campaign's sample cap and budget. */
export const COMMITTED: SampleStatus[] = ["approved", "order_created", "processing", "shipped", "delivered", "out_of_stock", "address_issue", "delayed"];

export const TRANSITIONS: Record<SampleStatus, SampleStatus[]> = {
  awaiting_approval: ["approved", "rejected", "duplicate", "cancelled", "approval_expired"],
  approved: ["order_created", "cancelled", "out_of_stock"],
  order_created: ["processing", "shipped", "cancelled", "out_of_stock", "address_issue"],
  processing: ["shipped", "cancelled", "out_of_stock", "address_issue", "delayed"],
  shipped: ["delivered", "delayed", "lost", "address_issue"],
  delayed: ["shipped", "delivered", "lost", "cancelled"],
  address_issue: ["processing", "shipped", "cancelled"],
  out_of_stock: ["processing", "cancelled"],
  delivered: [],
  lost: [],
  approval_expired: [],
  rejected: [],
  cancelled: [],
  duplicate: [],
};

export const canMove = (from: SampleStatus, to: SampleStatus) => TRANSITIONS[from]?.includes(to) ?? false;
export const isOpen = (s: SampleStatus) => !CLOSED.includes(s);

/** Cap and budget check before approving one more sample in a campaign. */
export function capCheck(c: { cap: number | null; budget: number | null; committedCount: number; committedCost: number; thisCost: number }): string | null {
  if (c.cap !== null && c.committedCount + 1 > c.cap) return `This campaign's cap of ${c.cap} sample${c.cap === 1 ? "" : "s"} is reached.`;
  if (c.budget !== null && c.committedCost + c.thisCost > c.budget + 1e-9)
    return `This would take sample spend to $${(c.committedCost + c.thisCost).toFixed(2)}, over the campaign's $${c.budget.toFixed(2)} budget.`;
  return null;
}

// ---------------------------------------------------------------------------
// Bulk status updates (paste from Seller Center, Shopify or a 3PL report)
// ---------------------------------------------------------------------------
const ALIASES: Record<string, SampleStatus> = {
  approved: "approved", "order created": "order_created", created: "order_created", "awaiting shipment": "processing",
  "to ship": "processing", processing: "processing", "in transit": "shipped", shipped: "shipped", fulfilled: "shipped",
  "out for delivery": "shipped", delivered: "delivered", completed: "delivered", "content pending": "delivered",
  delayed: "delayed", "shipment delayed": "delayed", lost: "lost", "failed delivery": "lost", "delivery failed": "lost",
  "address issue": "address_issue", "address problem": "address_issue", "out of stock": "out_of_stock",
  cancelled: "cancelled", canceled: "cancelled",
};
export type BulkRow = { order_id: string; status: SampleStatus; note: string | null };

/** "order id, status[, note]" per line (comma or tab). Unknown statuses are reported, never guessed. */
export function parseBulk(text: string): { rows: BulkRow[]; errors: string[] } {
  const rows: BulkRow[] = [], errors: string[] = [];
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).slice(0, 500);
  for (const [i, line] of lines.entries()) {
    const parts = line.split(/\t|,/).map((p) => p.trim().replace(/^"|"$/g, ""));
    if (i === 0 && /order/i.test(parts[0] ?? "") && /status/i.test(parts[1] ?? "")) continue; // header
    const [order, rawStatus, ...rest] = parts;
    if (!order || !/^[A-Za-z0-9#_.\-]{3,64}$/.test(order)) { errors.push(`Line ${i + 1}: the order ID "${order ?? ""}" doesn't look right.`); continue; }
    const status = ALIASES[(rawStatus ?? "").toLowerCase().replace(/[_-]/g, " ").replace(/\s+/g, " ")];
    if (!status) { errors.push(`Line ${i + 1}: "${rawStatus ?? ""}" isn't a status Meravo knows.`); continue; }
    rows.push({ order_id: order.replace(/^#/, ""), status, note: rest.join(", ").slice(0, 300) || null });
  }
  return { rows, errors };
}
