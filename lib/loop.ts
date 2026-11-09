// The weekly loop on Today (redesign step 3): brief → creators → sales → test, the same four beats the
// homepage shows. For each product, where it is in the loop this week. Pure: Today gathers the facts.

export const BEATS = [
  { key: "brief", day: "Monday", clause: "the brief lands" },
  { key: "creators", day: "Tuesday", clause: "creators take it" },
  { key: "sales", day: "Thursday", clause: "the sales show up" },
  { key: "test", day: "Monday again", clause: "a test settles it" },
] as const;
export type BeatKey = (typeof BEATS)[number]["key"];
export type CellTone = "good" | "warn" | "accent" | "neutral";
export type Cell = { text: string; tone: CellTone; href?: string } | null;

export type LoopFacts = {
  orgId: string;
  today: string; // YYYY-MM-DD
  ideas: { id: string; product_id: string; product: string; created_at: string; decision: "approve" | "reject" | null; guard: string; sell?: number | null }[];
  creators: { product_id: string; product: string; stage: string | null }[];
  sales: { product_id: string | null; product_name: string; units: number }[];
  tests: { hypothesis_id: string | null; status: string; latestVerdict: string | null; code: string; id: string }[];
};
export type LoopRow = { product_id: string; product: string; cells: Record<BeatKey, Cell>; at: number; activity: number };

const POSTED = new Set(["posted", "measured"]);
const SAID_YES = new Set(["accepted", "sample_sent", "sample_delivered", "posted", "measured"]);
const OUT = new Set(["invited", "replied", ...SAID_YES]);
const VERDICT: Record<string, { text: string; tone: CellTone }> = {
  b_wins: { text: "New idea won", tone: "good" },
  a_wins: { text: "Usual style won", tone: "neutral" },
  inconclusive: { text: "Too close to call", tone: "neutral" },
  too_early: { text: "Running", tone: "accent" },
  not_enough_data: { text: "Running, needs data", tone: "warn" },
};
const days = (a: string, b: string) => (Date.parse(b) - Date.parse(a.slice(0, 10))) / 86_400_000;

export function weeklyLoop(f: LoopFacts, limit = 5): LoopRow[] {
  const rows = new Map<string, LoopRow>();
  const row = (id: string, name: string) => {
    let r = rows.get(id);
    if (!r) {
      r = { product_id: id, product: name, cells: { brief: null, creators: null, sales: null, test: null }, at: -1, activity: 0 };
      rows.set(id, r);
    }
    if (!r.product && name) r.product = name;
    return r;
  };
  const productOfIdea = new Map(f.ideas.map((i) => [i.id, i]));

  // Brief: newest idea for the product in the last 7 days (else the newest approved one).
  const byProduct = new Map<string, LoopFacts["ideas"]>();
  for (const i of f.ideas) if (i.guard !== "blocked") byProduct.set(i.product_id, [...(byProduct.get(i.product_id) ?? []), i]);
  for (const [pid, list] of byProduct) {
    const fresh = list.filter((i) => days(i.created_at, f.today) <= 7);
    const waiting = fresh.filter((i) => i.decision === null).length;
    const approved = list.filter((i) => i.decision === "approve").length;
    const r = row(pid, list[0].product);
    const href = `/app/${f.orgId}/products/${pid}#ideas`;
    if (waiting) r.cells.brief = { text: `${waiting} waiting for you`, tone: "warn", href };
    else if (approved) r.cells.brief = { text: `${approved} approved`, tone: "good", href };
    else if (fresh.length) r.cells.brief = { text: "Turned down", tone: "neutral", href };
    if (r.cells.brief) { r.at = Math.max(r.at, 0); r.activity += fresh.length + approved; }
  }

  // Creators: pairs for the product by how far they got.
  const crew = new Map<string, { name: string; out: number; yes: number; posted: number }>();
  for (const c of f.creators) {
    const x = crew.get(c.product_id) ?? { name: c.product, out: 0, yes: 0, posted: 0 };
    if (c.stage && OUT.has(c.stage)) x.out++;
    if (c.stage && SAID_YES.has(c.stage)) x.yes++;
    if (c.stage && POSTED.has(c.stage)) x.posted++;
    crew.set(c.product_id, x);
  }
  for (const [pid, x] of crew) {
    if (!x.out) continue;
    const r = row(pid, x.name);
    r.cells.creators = x.posted
      ? { text: `${x.posted} posted`, tone: "good" }
      : x.yes
        ? { text: `${x.yes} said yes`, tone: "accent" }
        : { text: `${x.out} invited`, tone: "neutral" };
    r.at = Math.max(r.at, 1);
    r.activity += x.out;
  }

  // Sales: units in the last 90 days.
  for (const s of f.sales) {
    if (!s.product_id || s.units <= 0) continue;
    const r = row(s.product_id, s.product_name);
    r.cells.sales = { text: `${s.units.toLocaleString("en-US")} units`, tone: "good", href: `/app/${f.orgId}/economics` };
    r.at = Math.max(r.at, 2);
    r.activity += 1;
  }

  // Test: newest test on any of the product's ideas.
  for (const t of f.tests) {
    const idea = t.hypothesis_id ? productOfIdea.get(t.hypothesis_id) : undefined;
    if (!idea) continue;
    const r = row(idea.product_id, idea.product);
    if (r.cells.test) continue;
    const href = `/app/${f.orgId}/tests/${t.id}`;
    if (t.status === "completed" && t.latestVerdict) r.cells.test = { ...(VERDICT[t.latestVerdict] ?? { text: "Finished", tone: "neutral" }), href };
    else if (t.status === "running") r.cells.test = { ...(VERDICT[t.latestVerdict ?? "too_early"] ?? VERDICT.too_early), href };
    else if (t.status === "approved") r.cells.test = { text: "Ready to start", tone: "accent", href };
    else if (t.status === "draft") r.cells.test = { text: "Being planned", tone: "neutral", href };
    if (r.cells.test) { r.at = 3; r.activity += 2; }
  }

  return [...rows.values()]
    .filter((r) => r.at >= 0)
    .sort((a, b) => b.activity - a.activity || b.at - a.at || a.product.localeCompare(b.product))
    .slice(0, limit);
}
