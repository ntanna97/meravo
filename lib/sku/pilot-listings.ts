// PRD P2 · L2: listings for the launch wave. Pure: for each pilot product, where its TikTok Shop listing stands and
// whether "Write listings for my top 3" should write one. Never rewrites a listing that's being written, ready or approved.

export type DraftState = { product_id: string; id: string; status: string; guard_status: string | null; approved: boolean; created_at: string };
/** A draft still "writing" after this long never reached the kitchen (or got lost); it may be written again. */
export const STUCK_MS = 60 * 60 * 1000;
export type PilotListing = {
  product_id: string;
  state: "approved" | "ready" | "blocked_by_check" | "writing" | "paused" | "failed" | "none";
  label: string; draft_id: string | null; write: boolean;
};

/** `drafts` must be newest first (as `loadListingState` returns them). */
export function pilotListings(productIds: string[], drafts: DraftState[], nowMs = Date.now()): PilotListing[] {
  return productIds.map((pid) => {
    const mine = drafts.filter((d) => d.product_id === pid);
    const ever = mine.find((d) => d.approved);
    if (ever) return { product_id: pid, state: "approved", label: "Listing approved", draft_id: ever.id, write: false };
    const d = mine[0];
    if (!d) return { product_id: pid, state: "none", label: "No listing yet", draft_id: null, write: true };
    const stuck = nowMs - Date.parse(d.created_at) > STUCK_MS;
    if ((d.status === "pending" || d.status === "running") && !stuck) return { product_id: pid, state: "writing", label: "Writing…", draft_id: d.id, write: false };
    if (d.status === "completed" && d.guard_status === "blocked") return { product_id: pid, state: "blocked_by_check", label: "Draft failed the safety check: open it to see why", draft_id: d.id, write: false };
    if (d.status === "completed") return { product_id: pid, state: "ready", label: "Draft ready to approve", draft_id: d.id, write: false };
    // "blocked" = paused by the monthly AI budget; trying again is fine once there's budget.
    if (d.status === "blocked") return { product_id: pid, state: "paused", label: "Paused (AI budget)", draft_id: d.id, write: true };
    return { product_id: pid, state: "failed", label: "Didn't finish", draft_id: d.id, write: true };
  });
}

export const toWrite = (l: PilotListing[]) => l.filter((x) => x.write).map((x) => x.product_id);
