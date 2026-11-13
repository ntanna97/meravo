// The Today feed: everything waiting for a person, in one list. Pure code (no database,
// no AI): the page gathers the facts through RLS, this decides what to show and in what order.

export type Priority = 1 | 2 | 3; // 1 = decide now, 2 = do soon, 3 = worth doing
export type FeedItem = { key: string; priority: Priority; group: "decide" | "do" | "improve" | "fix"; title: string; detail?: string; href: string; cta: string; at?: string; /** Higher goes first within the same priority and group (e.g. ideas predicted to sell better). */ boost?: number };

export type Facts = {
  orgId: string;
  today: string; // YYYY-MM-DD
  ideas: { id: string; product_id: string; product: string; title: string; guard: "ok" | "flagged" | "blocked"; created_at: string; decision: "approve" | "reject" | null; hasTest: boolean; hasShortlist: boolean; source?: string; sell?: number | null }[];
  tests: { id: string; code: string; title: string; status: string; start_date: string | null; days: number; uploads: number; latestVerdict: string | null; latestReadoutId: string | null; decidedReadoutIds: string[]; created_at: string }[];
  creators: { creator_id: string; product_id: string; handle: string; product: string; stage: string | null; stage_at: string | null; hasApproval: boolean; shortlist_id: string | null;
    /** Posted-video check: whether a link was added, and the newest check (any post) for this creator × product. */
    hasPost?: boolean; latestCheck?: { status: string; verdict: string | null; at: string } }[];
  reviewQueue: number | null; // null = not a reviewer
  missingCostProducts: { id: string; name: string; units: number }[];
  unmatchedSalesNames: number;
  feeMissingWithOrders: boolean;
  unverifiedClaims: { product_id: string; product: string; count: number }[];
  failures: { what: string; error: string | null; href: string; at: string }[];
  tiktok?: { canManage: boolean; available: boolean; missing: number; needsAttention: boolean };

  /** Weekly briefs rhythm (option A). */
  weekly?: { hasProducts: boolean; briefsThisWeek: boolean; lastVideoUpload: string | null };
  /** Latest listing draft per product (launch kit). */
  listings?: { draft_id: string; product_id: string; product: string; status: string; guard: string | null; approved: boolean; created_at: string }[];
  /** The biggest finding of each headline skill that runs on the brand's own data (never the sample). */
  skillFindings?: { slug: string; skill: string; title: string; impact?: string; severity: "high" | "medium" | "low"; value?: number }[];
  /** Briefs written from breakdowns that nobody has decided on yet (completed, not blocked). */
  referenceBriefs?: { id: string; title: string | null; created_at: string }[];
  /** Running the client's ad accounts: change sets by state, and whether this month has an approved media plan. */
  agency?: { owner: boolean; toApprove: { id: string; title: string; n: number }[]; toApply: { id: string; title: string }[]; notMatching: { id: string; title: string }[]; planMissing: boolean; planDraft: boolean };
};

const addDays = (day: string, n: number) => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const VERDICT: Record<string, string> = {
  b_wins: "the new idea won", a_wins: "the new idea lost", inconclusive: "too close to call", not_enough_data: "not enough data",
};

export function buildFeed(f: Facts): FeedItem[] {
  const base = `/app/${f.orgId}`;
  const items: FeedItem[] = [];

  if (f.tiktok?.canManage && f.tiktok.available) {
    if (f.tiktok.needsAttention) items.push({ key: "tiktok-attention", priority: 2, group: "fix", title: "Reconnect TikTok access that needs attention", detail: "Review the affected account and approve access again.", href: `${base}/connections`, cta: "Review connections" });
    else if (f.tiktok.missing > 0) items.push({ key: "tiktok-connect", priority: 2, group: "do", title: "Finish connecting your TikTok accounts", detail: "One guided setup for Shop, Ads, organic insights and seller affiliates.", href: `${base}/connections`, cta: "Connect TikTok" });
  }

  for (const x of f.failures)
    items.push({ key: `fail-${x.href}-${x.at}`, priority: 1, group: "fix", title: `${x.what} didn't finish`, detail: x.error ?? undefined, href: x.href, cta: "Look", at: x.at });

  // Undecided weekly briefs older than two weeks stop being urgent: they're rolled into one tidy-up item.
  // The same brief title for the same product (written in different weeks) shows once: the newest.
  const staleCut = addDays(f.today, -14);
  const seenBrief = new Set<string>();
  let staleBriefs = 0;
  const ideas = [...f.ideas].sort((a, b) => b.created_at.localeCompare(a.created_at));
  for (const i of ideas) {
    const brief = i.source === "weekly_brief";
    if (brief && i.decision === null && i.guard !== "blocked") {
      const k = `${i.product_id}\u0001${i.title.trim().toLowerCase()}`;
      if (seenBrief.has(k)) continue;
      seenBrief.add(k);
      if (i.created_at.slice(0, 10) < staleCut) { staleBriefs++; continue; }
    }
    if (i.decision === null && i.guard !== "blocked")
      items.push({
        key: `idea-${i.id}`, priority: 1, group: "decide", title: brief ? `Approve or reject the brief “${i.title}”` : `Approve or reject the idea “${i.title}”`,
        detail: `${i.product}${brief ? ` · brief from ${i.created_at.slice(0, 10) >= addDays(f.today, -7) ? "this week" : "last week"}` : ""}${i.sell ? ` · predicted ${i.sell}× average` : ""}${i.guard === "flagged" ? " · has a safety warning to check" : ""}`,
        href: brief ? `${base}/briefs?product=${i.product_id}#brief-${i.id}` : `${base}/products/${i.product_id}#idea-${i.id}`, cta: "Decide", at: i.created_at,
        boost: i.sell && i.sell > 1 ? i.sell - 1 : 0,
      });
    else if (i.decision === "approve" && !i.hasTest && !i.hasShortlist)
      items.push({
        key: `idea-next-${i.id}`, priority: 3, group: "improve", title: `Plan a test or find creators for “${i.title}”`,
        detail: i.product, href: `${base}/products/${i.product_id}#idea-${i.id}`, cta: "Open", at: i.created_at,
      });
  }

  if (staleBriefs > 0)
    items.push({ key: "stale-briefs", priority: 3, group: "improve", title: `${staleBriefs} older brief${staleBriefs === 1 ? "" : "s"} never got a decision`, detail: "Over two weeks old. Approve the ones still worth filming; the rest can stay undecided.", href: `${base}/briefs#earlier`, cta: "Tidy up" });

  for (const s of f.skillFindings ?? [])
    items.push({ key: `skill-${s.slug}`, priority: s.severity === "high" ? 2 : 3, group: s.severity === "high" ? "fix" : "improve", title: s.title, detail: `${s.skill}${s.impact ? ` · ${s.impact}` : ""} · from your own ad data`, href: `${base}/skills/${s.slug}`, cta: "See the fix", boost: s.value ?? 0 });

  for (const t of f.tests) {
    const href = `${base}/tests/${t.id}`;
    if (t.status === "draft") {
      items.push({ key: `test-draft-${t.id}`, priority: 1, group: "decide", title: `Approve the test plan ${t.code}`, detail: t.title, href, cta: "Review plan", at: t.created_at });
      continue;
    }
    if (!["approved", "running", "completed"].includes(t.status)) continue;
    const ends = t.start_date ? addDays(t.start_date, t.days - 1) : null;
    const ended = ends !== null && ends < f.today;
    if (t.latestReadoutId && t.latestVerdict && t.latestVerdict !== "too_early" && !t.decidedReadoutIds.includes(t.latestReadoutId)) {
      items.push({ key: `test-decide-${t.id}`, priority: 1, group: "decide", title: `Pick the next move for ${t.code}: ${VERDICT[t.latestVerdict] ?? t.latestVerdict}`, detail: t.title, href: `${href}#result`, cta: "Decide" });
    } else if (ended && (!t.latestVerdict || t.latestVerdict === "too_early")) {
      items.push({ key: `test-upload-${t.id}`, priority: 1, group: "do", title: `Upload the final results for ${t.code}`, detail: `${t.title} · the test window ended ${ends}`, href: `${href}#result`, cta: "Upload" });
    } else if (t.uploads === 0 && t.status === "approved") {
      const late = t.start_date !== null && t.start_date <= f.today;
      items.push({
        key: `test-setup-${t.id}`, priority: late ? 1 : 2, group: "do",
        title: late ? `${t.code} should have started: set it up in TikTok Ads Manager` : `Set up ${t.code} in TikTok Ads Manager`,
        detail: `${t.title}${t.start_date ? ` · starts ${t.start_date}` : " · no start date yet"}`, href, cta: "See steps",
      });
    }
  }

  for (const c of f.creators) {
    const href = c.shortlist_id ? `${base}/creators/${c.shortlist_id}#c-${c.creator_id}` : `${base}/creators`;
    const stage = c.stage ?? "found";
    if (c.hasApproval && (stage === "found" || stage === "reviewed"))
      items.push({ key: `cr-send-${c.creator_id}-${c.product_id}`, priority: 2, group: "do", title: `Send your approved message to @${c.handle}, then mark them invited`, detail: c.product, href, cta: "Open" });
    else if (stage === "replied")
      items.push({ key: `cr-reply-${c.creator_id}-${c.product_id}`, priority: 1, group: "decide", title: `Answer @${c.handle}'s reply`, detail: c.product, href: `${base}/creators/people/${c.creator_id}`, cta: "Open" });
    else if (stage === "sample_delivered" && c.stage_at && c.stage_at.slice(0, 10) <= addDays(f.today, -21))
      items.push({ key: `cr-checkin-${c.creator_id}-${c.product_id}`, priority: 3, group: "do", title: `Check in with @${c.handle}`, detail: `${c.product} · sample delivered 3+ weeks ago`, href: `${base}/creators/people/${c.creator_id}`, cta: "Open" });
    else if (stage === "accepted")
      items.push({ key: `cr-sample-${c.creator_id}-${c.product_id}`, priority: 2, group: "do", title: `Send a sample to @${c.handle}`, detail: `${c.product} · they accepted`, href, cta: "Open" });
    else if (stage === "sample_sent" && c.stage_at && c.stage_at.slice(0, 10) <= addDays(f.today, -14))
      items.push({ key: `cr-posted-${c.creator_id}-${c.product_id}`, priority: 3, group: "do", title: `Check whether @${c.handle} has posted`, detail: `${c.product} · sample sent over 2 weeks ago`, href, cta: "Open" });
    else if (stage === "posted" && !c.hasPost)
      items.push({ key: `cr-link-${c.creator_id}-${c.product_id}`, priority: 2, group: "do", title: `Paste @${c.handle}'s video link to check it`, detail: `${c.product} · checks wording and the #ad label`, href, cta: "Open" });
    const v = c.latestCheck?.status === "completed" ? c.latestCheck.verdict : null;
    if (v === "take_down" || v === "fix")
      items.push({
        key: `cr-check-${c.creator_id}-${c.product_id}`, priority: 1, group: "fix",
        title: v === "take_down" ? `Ask @${c.handle} to take their video down and re-post` : `Ask @${c.handle} to fix their video`,
        detail: `${c.product} · the post check found a problem`, href, cta: "See what", at: c.latestCheck!.at,
      });
  }

  if (f.weekly?.hasProducts) {
    if (!f.weekly.briefsThisWeek)
      items.push({ key: "weekly-briefs", priority: 2, group: "do", title: "Write this week's briefs", detail: "Three ready-to-film briefs per hero product, built from what sold.", href: `${base}/briefs`, cta: "Open briefs" });
    const stale = !f.weekly.lastVideoUpload || f.weekly.lastVideoUpload.slice(0, 10) < addDays(f.today, -14);
    if (stale)
      items.push({
        key: "video-upload", priority: 3, group: "improve",
        title: f.weekly.lastVideoUpload ? "Upload fresh TikTok Shop video performance" : "Upload your TikTok Shop video performance",
        detail: "Briefs are only as current as the sales data behind them.", href: `${base}/data`, cta: "Upload",
      });
  }

  for (const l of f.listings ?? []) {
    if (l.status === "completed" && !l.approved && l.guard !== "blocked")
      items.push({ key: `listing-${l.draft_id}`, priority: 1, group: "decide", title: `Approve the TikTok Shop listing for ${l.product}`, detail: "Draft ready in the launch kit", href: `${base}/launch/${l.product_id}`, cta: "Review", at: l.created_at });
    else if (l.status === "completed" && l.guard === "blocked")
      items.push({ key: `listing-fix-${l.draft_id}`, priority: 2, group: "fix", title: `The listing draft for ${l.product} was blocked by the safety check`, detail: "Fix the fact sheet or write a fresh draft", href: `${base}/launch/${l.product_id}`, cta: "Look", at: l.created_at });
  }

  for (const r of f.referenceBriefs ?? [])
    items.push({ key: `ref-brief-${r.id}`, priority: 1, group: "decide", title: `Approve the brief “${r.title ?? "from your references"}”`, detail: "Written from videos you broke down. Approve it before sharing it with a creator or agency.", href: `${base}/briefs/ref/${r.id}`, cta: "Review", at: r.created_at });

  if (f.agency) {
    for (const c of f.agency.notMatching)
      items.push({ key: `change-mismatch-${c.id}`, priority: 1, group: "fix", title: `“${c.title}” was marked applied, but the ad account doesn't match`, detail: "Open it to see which changes didn't land.", href: `${base}/changes/${c.id}`, cta: "Look" });
    for (const c of f.agency.toApprove)
      items.push({ key: `change-approve-${c.id}`, priority: f.agency.owner ? 1 : 2, group: f.agency.owner ? "decide" : "do", title: `${f.agency.owner ? "Approve" : "Waiting for an owner to approve"} “${c.title}”`, detail: `${c.n} change${c.n === 1 ? "" : "s"} to the ad account. Nothing happens until an owner approves.`, href: `${base}/changes/${c.id}`, cta: "Review" });
    for (const c of f.agency.toApply)
      items.push({ key: `change-apply-${c.id}`, priority: 2, group: "do", title: `Apply “${c.title}” in the ad platform`, detail: "Approved. Download the file, import it, then mark it applied.", href: `${base}/changes/${c.id}`, cta: "Open" });
    if (f.agency.planDraft && f.agency.owner)
      items.push({ key: "plan-approve", priority: 1, group: "decide", title: "Approve this month's media plan", detail: "A newer version is waiting. Pacing and budget checks use the approved one.", href: `${base}/plan`, cta: "Review" });
    else if (f.agency.planMissing)
      items.push({ key: "plan-missing", priority: 2, group: "do", title: "Set this month's media plan", detail: "Budget by channel and targets. Pacing and budget changes are judged against it.", href: `${base}/plan`, cta: "Open the plan" });
  }

  if (f.reviewQueue)
    items.push({ key: "review", priority: 2, group: "do", title: `${f.reviewQueue}${f.reviewQueue >= 200 ? "+" : ""} video label${f.reviewQueue === 1 ? "" : "s"} to check`, detail: "Expert answers make “What works” and the AI's ideas more trustworthy.", href: `${base}/review`, cta: "Review" });

  if (f.feeMissingWithOrders)
    items.push({ key: "fee", priority: 2, group: "improve", title: "Set your TikTok Shop fee %", detail: "Profit counts fees as $0 until you do.", href: `${base}/economics`, cta: "Set fee" });
  for (const p of f.missingCostProducts)
    items.push({ key: `cost-${p.id}`, priority: 2, group: "improve", title: `Add the unit cost for ${p.name}`, detail: `${p.units} units sold recently have no cost, so profit is overstated.`, href: `${base}/economics`, cta: "Add cost" });
  if (f.unmatchedSalesNames > 0)
    items.push({ key: "unmatched", priority: 3, group: "improve", title: `${f.unmatchedSalesNames} product name${f.unmatchedSalesNames === 1 ? "" : "s"} in your orders don't match a Meravo product`, detail: "Add those products so their sales and costs line up.", href: `${base}/economics`, cta: "See which" });
  for (const u of f.unverifiedClaims)
    items.push({ key: `claims-${u.product_id}`, priority: 3, group: "improve", title: `Verify ${u.count} claim${u.count === 1 ? "" : "s"} on ${u.product}`, detail: "The AI only uses verified claims (each needs a source).", href: `${base}/products/${u.product_id}`, cta: "Verify" });

  const order = { decide: 0, fix: 1, do: 2, improve: 3 } as const;
  return items.sort((a, b) => a.priority - b.priority || order[a.group] - order[b.group] || (b.boost ?? 0) - (a.boost ?? 0) || (b.at ?? "").localeCompare(a.at ?? ""));
}
