// Step 51: the test checklist. Each step of Meravo, how to try it, and how to tell from the database whether it
// worked. Pure definitions + status logic (unit-tested); the page runs the queries through the signed-in admin's RLS.

export type Group = "Set up" | "Public data" | "Sales (test kit)" | "Creators" | "Skincare market";
export type Check = {
  key: string; group: Group; title: string; how: string; path: string; table: string;
  /** Extra equality filters, e.g. { kind: "ideas" } */
  eq?: Record<string, string>;
  /** Filter for "not null" columns */
  notNull?: string[];
  /** Status column and the values that count as success. Without it, any row = success. */
  status?: { column: string; ok: string[]; fail?: string[] };
  /** Shared market tables have no org_id */
  shared?: boolean;
  costs?: string;
};

export const CHECKS: Check[] = [
  { key: "products", group: "Set up", title: "Add a product", how: "Products → add one (or import the sample Shopify file)", path: "products", table: "products" },
  { key: "claims", group: "Set up", title: "Verify a product claim", how: "Open a product → mark a claim Verified with a source", path: "products", table: "product_claims", status: { column: "status", ok: ["verified"] } },
  { key: "amazon", group: "Set up", title: "Upload Amazon sales (SKU priority)", how: "SKU priority → Amazon sales (test kit file) → enter the dates → Save", path: "launch/priority", table: "commerce_uploads", eq: { kind: "amazon_sales" }, status: { column: "status", ok: ["completed"], fail: ["failed"] } },
  { key: "dtc", group: "Set up", title: "Upload website sales (SKU priority)", how: "SKU priority → Website sales (test kit file) → Save", path: "launch/priority", table: "commerce_uploads", eq: { kind: "dtc_sales" }, status: { column: "status", ok: ["completed"], fail: ["failed"] } },
  { key: "collection", group: "Public data", title: "Collect public videos", how: "Content library → search a hashtag (about 30 videos)", path: "library", table: "content_collections", eq: { purpose: "manual" }, status: { column: "status", ok: ["completed"], fail: ["failed", "blocked"] }, costs: "~$0.05–0.20" },
  { key: "labels", group: "Public data", title: "AI labels on those videos", how: "Starts by itself after a collection", path: "library", table: "content_tag_runs", status: { column: "status", ok: ["completed"], fail: ["failed", "blocked"] }, costs: "~$0.05" },
  { key: "ideas", group: "Public data", title: "Creative ideas", how: "Open a product → Get creative ideas", path: "products", table: "hypothesis_runs", eq: { kind: "ideas" }, status: { column: "status", ok: ["completed"], fail: ["failed", "blocked"] }, costs: "~$0.03" },
  { key: "approve", group: "Public data", title: "Approve an idea", how: "On an idea → Approve", path: "products", table: "hypothesis_decisions", eq: { decision: "approve" } },
  { key: "teardown", group: "Public data", title: "Video breakdowns (public mode)", how: "Teardown → Break down my videos", path: "teardown", table: "teardown_runs", eq: { kind: "auto" }, status: { column: "status", ok: ["completed"], fail: ["failed", "blocked"] }, costs: "~$1–3" },
  { key: "competitor", group: "Public data", title: "Competitor breakdown", how: "Teardown → Competitors → add a handle → Collect → Break down their top 8", path: "teardown", table: "teardown_runs", notNull: ["competitor_id"], status: { column: "status", ok: ["completed"], fail: ["failed", "blocked"] }, costs: "~$1–2" },
  { key: "feed", group: "Public data", title: "Top content refresh", how: "Top content → settings → Refresh now (owner)", path: "discover", table: "content_collections", eq: { purpose: "feed_category" }, status: { column: "status", ok: ["completed"], fail: ["failed", "blocked"] }, costs: "~$0.50–1" },
  { key: "picked", group: "Public data", title: "Break down picked videos", how: "Top content → tick 2 → Break down the ticked videos", path: "discover", table: "teardown_runs", eq: { kind: "picked" }, status: { column: "status", ok: ["completed"], fail: ["failed", "blocked"] }, costs: "~$0.20" },
  { key: "refbrief", group: "Public data", title: "Write a brief from breakdowns", how: "Compare page → Write a brief → approve it", path: "briefs", table: "reference_briefs", status: { column: "status", ok: ["completed"], fail: ["failed", "blocked"] }, costs: "~$0.05" },
  { key: "share", group: "Public data", title: "Share a brief link", how: "Approved brief → Share it → open the link in a private window", path: "briefs", table: "brief_shares" },
  { key: "listing", group: "Public data", title: "TikTok Shop listing draft", how: "Launch → write a listing → approve", path: "launch", table: "listing_drafts", status: { column: "status", ok: ["completed"], fail: ["failed", "blocked"] }, costs: "~$0.03" },
  { key: "shopvideos", group: "Sales (test kit)", title: "Upload video sales", how: "Download the test kit's video file → Weekly briefs → upload", path: "briefs", table: "commerce_uploads", eq: { kind: "shop_videos" }, status: { column: "status", ok: ["completed"], fail: ["failed"] } },
  { key: "weekly", group: "Sales (test kit)", title: "Weekly briefs", how: "Weekly briefs → Write this week's briefs", path: "briefs", table: "hypothesis_runs", eq: { kind: "weekly_brief" }, status: { column: "status", ok: ["completed"], fail: ["failed", "blocked"] }, costs: "~$0.05" },
  { key: "orders", group: "Sales (test kit)", title: "Upload orders", how: "Download the test kit's orders file → Economics → upload", path: "economics", table: "commerce_uploads", eq: { kind: "shop_orders" }, status: { column: "status", ok: ["completed"], fail: ["failed"] } },
  { key: "adspend", group: "Sales (test kit)", title: "Upload ad spend", how: "Download the test kit's ad spend file → Economics → upload", path: "economics", table: "commerce_uploads", eq: { kind: "ad_spend" }, status: { column: "status", ok: ["completed"], fail: ["failed"] } },
  { key: "testplan", group: "Sales (test kit)", title: "Plan and approve a test", how: "Approved idea → Plan a test → approve the plan", path: "tests", table: "experiment_approvals" },
  { key: "testresults", group: "Sales (test kit)", title: "Upload test results", how: "Download the test kit's ads report (after approving a test) → the test → upload", path: "tests", table: "experiment_readouts" },
  { key: "shortlist", group: "Creators", title: "Find creators for an idea", how: "Approved idea → Find creators", path: "creators", table: "creator_shortlists", status: { column: "status", ok: ["completed"], fail: ["failed"] } },
  { key: "invite", group: "Creators", title: "Write an invitation", how: "Creators → a campaign → add a creator → Conversation → Write invitation", path: "creators", table: "outreach_drafts", status: { column: "status", ok: ["completed"], fail: ["failed", "blocked"] }, costs: "~$0.02" },
  { key: "sent", group: "Creators", title: "Record or send an invitation", how: "Approve it → I sent it (or Send by email to yourself)", path: "creators", table: "creator_messages", eq: { direction: "out" } },
  { key: "reply", group: "Creators", title: "Paste a creator reply", how: "Conversation → Paste their reply (write one yourself)", path: "creators/inbox", table: "reply_suggestions", status: { column: "status", ok: ["completed"], fail: ["failed", "blocked"] }, costs: "~$0.01" },
  { key: "sample", group: "Creators", title: "Approve a sample", how: "Creator → Products & samples → request → approve", path: "creators/samples", table: "sample_events", eq: { status: "approved" } },
  { key: "shopify", group: "Creators", title: "Connect a Shopify test store", how: "Connections → Shopify (use a free development store)", path: "connections", table: "shopify_connections", status: { column: "status", ok: ["connected"], fail: ["needs_attention"] } },
  { key: "shopifyorder", group: "Creators", title: "Sample order in Shopify", how: "Approved gifted sample → Create Shopify order", path: "creators/samples", table: "shopify_sample_orders", status: { column: "status", ok: ["draft_created", "invoice_sent", "ordered"], fail: ["failed", "blocked"] } },
  { key: "postcheck", group: "Creators", title: "Posted video check", how: "Shortlist → creator at 'posted' → paste a public TikTok link → check", path: "creators", table: "post_checks", status: { column: "status", ok: ["completed"], fail: ["failed", "blocked"] }, costs: "~$0.05" },
  { key: "tracker", group: "Skincare market", title: "Daily sales snapshot", how: "Skincare sales → Take today's snapshot now (needs SALES_TRACKER_ENABLED=true)", path: "market", table: "market_runs", shared: true, status: { column: "status", ok: ["completed"], fail: ["failed", "skipped"] }, costs: "~$0.25/day" },
  { key: "matching", group: "Skincare market", title: "Jump → video matching", how: "Runs by itself after snapshots once jumps appear (about a week)", path: "market", table: "market_match_runs", shared: true, status: { column: "status", ok: ["completed"], fail: ["failed", "skipped"] }, costs: "~$0.30/run" },
  { key: "marketlabels", group: "Skincare market", title: "Labels on videos that sold", how: "Runs by itself after matching", path: "market", table: "market_label_runs", shared: true, status: { column: "status", ok: ["completed"], fail: ["failed", "skipped"] }, costs: "~$0.02/run" },
];

export type Row = Record<string, unknown>;
export type CheckState = { state: "pass" | "fail" | "running" | "todo"; at: string | null; error: string | null };

/** From a check's most recent rows (newest first): passed if any succeeded; else failed / running / not tried. */
export function stateOf(check: Check, rows: Row[]): CheckState {
  if (!rows.length) return { state: "todo", at: null, error: null };
  const at = (r: Row) => (r.completed_at ?? r.created_at ?? null) as string | null;
  const s = check.status;
  if (!s) return { state: "pass", at: at(rows[0]), error: null };
  const ok = rows.find((r) => s.ok.includes(String(r[s.column])));
  if (ok) return { state: "pass", at: at(ok), error: null };
  const latest = rows[0];
  if (s.fail?.includes(String(latest[s.column]))) return { state: "fail", at: at(latest), error: (latest.error as string | null) ?? `Status: ${latest[s.column]}` };
  return { state: "running", at: at(latest), error: null };
}

export function summary(states: CheckState[]) {
  return { pass: states.filter((s) => s.state === "pass").length, fail: states.filter((s) => s.state === "fail").length, total: states.length };
}
