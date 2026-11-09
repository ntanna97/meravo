import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { ActionForm } from "@/components/action-form";
import { Status } from "@/components/status";
import { inputClass } from "@/lib/ui";
import { DIMENSIONS, STAGES, TIERS, tierOf, WEIGHTS, type Breakdown, type Dimension, type Stage } from "@/lib/creators/match";
import { latest, nextAction, type PairEvent } from "@/lib/creators/crm";
import { VERDICTS, type Verdict } from "@/lib/creators/compliance";
import { addContact, addToCampaign, recordPayment, requestSample, retireContact, updateRelationship } from "../../crm-actions";
import { loadResults } from "../../results-data";
import { ResultPanel } from "../../result-panel";
import { SampleCard, type SampleEventRow, type SampleRow } from "../../sample-card";
import { shopifyOrders, stockByProduct } from "../../stock";
import { AutoRefresh } from "../../../products/import/[importId]/auto-refresh";
import { OutreachWriter, type ApprovalRow, type DraftRow } from "./outreach-writer";
import { InboxSection, type InboundRow, type SuggestionRow } from "./inbox-section";
import { loadFollowUps } from "../../follow-up-data";
import { FollowUpCard, type PairApproval } from "../../follow-up-card";
import type { ContactRow, EmailSendRow } from "../../send-options";
import { CONTACT_CHANNELS } from "@/lib/email/email";

export const metadata = { title: "Creator · Meravo" };

const TABS = [
  ["overview", "Overview"], ["conversation", "Conversation"], ["samples", "Products & samples"], ["briefs", "Creative briefs"], ["performance", "Performance"],
] as const;
type Tab = (typeof TABS)[number][0];
const REL: Record<string, string> = { prospect: "Prospect", active: "Active", paused: "Paused", do_not_contact: "Do not contact" };
const one = <T,>(x: T | T[] | null): T | null => (Array.isArray(x) ? (x[0] ?? null) : x);
const when = (s: string) => new Date(s).toLocaleString("en-US", { timeZone: "America/New_York", dateStyle: "medium", timeStyle: "short" });
const fmt = (n: number | null) => (n === null ? "–" : new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(n));
const usd = (n: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(n);

async function Creator({ params, searchParams }: { params: Promise<{ orgId: string; creatorId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { orgId, creatorId } = await params;
  const sp = await searchParams;
  const tab: Tab = (TABS.map((t) => t[0]) as string[]).includes(String(sp.tab)) ? (sp.tab as Tab) : "overview";
  const supabase = await createClient();
  const { data: c } = await supabase.from("brand_creators")
    .select("id, handle, display_name, followers, verified, is_seller, bio, first_found_at")
    .eq("id", creatorId).eq("org_id", orgId).maybeSingle();
  if (!c) notFound();

  const [rel, member, campaigns, matches, events, approvals, posts, products, sold] = await Promise.all([
    supabase.from("creator_relationships").select("status, preferences, restrictions, dnc_reason, updated_at").eq("org_id", orgId).eq("creator_id", creatorId).maybeSingle(),
    supabase.from("campaign_creators").select("campaign_id, created_at").eq("creator_id", creatorId),
    supabase.from("affiliate_campaigns").select("id, name, status, product_id, commission_pct").eq("org_id", orgId).order("created_at", { ascending: false }).limit(100),
    supabase.from("creator_matches").select("score, reasons, breakdown, evidence_video_ids, created_at, creator_shortlists(products(name))").eq("creator_id", creatorId).order("created_at", { ascending: false }).limit(10),
    supabase.from("creator_pipeline_events").select("creator_id, product_id, stage, note, created_at").eq("creator_id", creatorId).order("seq", { ascending: false }).limit(500),
    supabase.from("creator_outreach_approvals").select("id, product_id, campaign_id, message, brief, created_at").eq("creator_id", creatorId).order("seq", { ascending: false }).limit(50),
    supabase.from("creator_posts").select("id, product_id, url, created_at").eq("creator_id", creatorId).order("created_at", { ascending: false }),
    supabase.from("products").select("id, name").eq("org_id", orgId).limit(500),
    supabase.rpc("shop_videos_latest", { p_org: orgId, p_product: null }).limit(5000),
  ]);
  const { data: auth } = await supabase.auth.getUser();
  const [{ data: draftRows }, { data: msgRows }, { data: sugRows }, { data: sampleRows }, { data: sampleEvents }, { data: myRole }] = await Promise.all([
    supabase.from("outreach_drafts").select("id, campaign_id, status, message, fit_reason, brief_points, videos_used, guard_status, guard_findings, error, created_at").eq("creator_id", creatorId).order("created_at", { ascending: false }).limit(50),
    supabase.from("creator_messages").select("id, product_id, approval_id, direction, kind, channel, body, status, sent_at").eq("creator_id", creatorId).order("seq", { ascending: false }).limit(200),
    supabase.from("reply_suggestions").select("id, message_id, status, intent, summary, asked_commission_pct, asked_fee_usd, shared_preference, suggested_reply, needs_human, human_reason, guard_status, guard_findings, error").eq("creator_id", creatorId).order("created_at", { ascending: false }).limit(100),
    supabase.from("sample_requests").select("id, creator_id, product_id, campaign_id, path, sku, quantity, product_cost_usd, shipping_cost_usd, fulfillment_owner, note, status, source_system, external_order_id, created_at, updated_at").eq("creator_id", creatorId).order("created_at", { ascending: false }),
    supabase.from("sample_events").select("sample_id, from_status, status, note, external_order_id, tracking_ref, created_at, sample_requests!inner(creator_id)").eq("sample_requests.creator_id", creatorId).order("seq", { ascending: false }).limit(200),
    supabase.from("memberships").select("role").eq("org_id", orgId).eq("user_id", auth.user?.id ?? "").maybeSingle(),
  ]);
  const samples = (sampleRows ?? []) as SampleRow[];
  const stock = tab === "samples" ? await stockByProduct(supabase, orgId) : new Map<string, number>();
  const shop = tab === "samples" ? await shopifyOrders(supabase, orgId, [creatorId]) : { connected: false, bySample: new Map(), emailsByCreator: new Map() };
  const [{ data: contactRows }, { data: emailCfg }, { data: sendRows }] = await Promise.all([
    supabase.from("creator_contacts").select("id, creator_id, channel, value, source, retired_at").eq("creator_id", creatorId).order("created_at"),
    supabase.from("email_settings").select("enabled").eq("org_id", orgId).maybeSingle(),
    supabase.from("email_sends").select("id, approval_id, status, error, created_at").eq("creator_id", creatorId).order("created_at", { ascending: false }).limit(200),
  ]);
  const contacts = (contactRows ?? []) as (ContactRow & { source: string })[];
  const emailOn = !!emailCfg?.enabled;
  const sends = (sendRows ?? []) as EmailSendRow[];
  const nowMs = Date.parse(new Date().toISOString());
  const results = tab === "performance" ? await loadResults(supabase, orgId, creatorId) : null;
  const { data: payRows } = tab === "performance"
    ? await supabase.from("creator_payments").select("kind, amount_usd, paid_on, note").eq("creator_id", creatorId).order("seq", { ascending: false }).limit(100)
    : { data: [] as { kind: string; amount_usd: number; paid_on: string; note: string | null }[] };
  const followUps = tab === "conversation" ? await loadFollowUps(supabase, orgId, creatorId) : [];
  const isOwner = myRole?.role === "owner";
  const drafts: DraftRow[] = [];
  for (const d of (draftRows ?? []) as DraftRow[]) if (!drafts.some((x) => x.campaign_id === d.campaign_id)) drafts.push(d);
  const msgs = (msgRows ?? []) as { id: string; product_id: string; approval_id: string | null; direction: string; kind: string; channel: string; body: string; status: string; sent_at: string }[];
  const suggestions = (sugRows ?? []) as SuggestionRow[];
  const writing = drafts.some((d) => d.status === "pending" || d.status === "running") || suggestions.some((x) => x.status === "pending" || x.status === "running");
  const postIds = (posts.data ?? []).map((p) => p.id as string);
  const { data: checks } = postIds.length
    ? await supabase.from("post_checks").select("post_id, status, verdict, created_at").in("post_id", postIds).order("created_at", { ascending: false })
    : { data: [] as { post_id: string; status: string; verdict: Verdict | null; created_at: string }[] };

  const productName = new Map((products.data ?? []).map((p) => [p.id as string, p.name as string]));
  const status = rel.data?.status ?? "prospect";
  const dnc = status === "do_not_contact";
  const memberOf = new Set((member.data ?? []).map((m) => m.campaign_id as string));
  const myCampaigns = (campaigns.data ?? []).filter((x) => memberOf.has(x.id));
  const otherCampaigns = (campaigns.data ?? []).filter((x) => !memberOf.has(x.id) && x.status === "active");
  const ev = (events.data ?? []) as (PairEvent & { note: string | null })[];
  const cur = latest(ev);
  const approvedProducts = new Set((approvals.data ?? []).map((a) => a.product_id as string));
  const postedProducts = new Set((posts.data ?? []).map((p) => p.product_id as string));
  const latestCheck = new Map<string, Verdict>();
  for (const ch of checks ?? []) {
    const p = (posts.data ?? []).find((x) => x.id === ch.post_id);
    if (p && ch.status === "completed" && ch.verdict && !latestCheck.has(p.product_id)) latestCheck.set(p.product_id, ch.verdict as Verdict);
  }
  // One line per product this creator is involved with (campaigns, events, approvals).
  const productIds = new Set<string>([...myCampaigns.map((x) => x.product_id as string), ...ev.map((e) => e.product_id), ...approvedProducts]);
  const now = new Date().toISOString();
  const actions = [...productIds].map((pid) => {
    const e = cur.get(`${creatorId}|${pid}`) ?? null;
    return {
      pid, stage: (e?.stage as Stage) ?? null, at: e?.created_at ?? null,
      next: nextAction({
        doNotContact: dnc, stage: (e?.stage as Stage) ?? null, stageAt: e?.created_at ?? null, now, hasApproval: approvedProducts.has(pid),
        hasPost: postedProducts.has(pid), check: latestCheck.get(pid) ?? null, inCampaign: myCampaigns.some((x) => x.product_id === pid),
      }),
    };
  }).sort((a, b) => (b.at ?? "").localeCompare(a.at ?? ""));
  const sales = ((sold.data ?? []) as { creator: string | null; views: number; gmv_usd: number; caption: string | null; video_ref: string; tiktok_id: string | null }[])
    .filter((s) => s.creator && s.creator.replace(/^@/, "").toLowerCase() === c.handle.toLowerCase());
  const totalGmv = sales.reduce((a, s) => a + Number(s.gmv_usd), 0);
  const totalViews = sales.reduce((a, s) => a + Number(s.views), 0);
  const m0 = (matches.data ?? [])[0] ?? null;
  const breakdown = (m0?.breakdown ?? null) as Breakdown | null;
  const base = `/app/${orgId}/creators/people/${creatorId}`;

  return (
    <>
      <p className="text-sm opacity-80"><Link href={`/app/${orgId}/creators`} className="underline">Affiliate operations</Link></p>
      <div className="mt-3 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">
            @{c.handle}{c.verified && <span> (verified)</span>}
          </h1>
          <p className="page-summary">
            {c.display_name ? `${c.display_name} · ` : ""}<strong>{fmt(c.followers)} followers</strong> · {TIERS[tierOf(c.followers)]}
            {c.is_seller ? " · sells on TikTok Shop" : ""} ·{" "}
            <a className="underline" href={`https://www.tiktok.com/@${encodeURIComponent(c.handle)}`} target="_blank" rel="noopener noreferrer nofollow">TikTok profile</a>
          </p>
        </div>
        <Status tone={dnc ? "urgent" : status === "active" ? "good" : status === "paused" ? "warn" : "neutral"} className="text-sm font-semibold">{REL[status]}</Status>
      </div>
      {sp.saved === "1" && <p className="mt-4 rounded-lg border border-emerald-600/40 bg-emerald-600/10 px-4 py-2 text-sm">Saved.</p>}
      {sp.added && <p className="mt-4 rounded-lg border border-emerald-600/40 bg-emerald-600/10 px-4 py-2 text-sm">Added to the campaign.</p>}

      <section className="mt-6 rounded-xl border-2 border-[var(--accent)] p-5" aria-labelledby="next-h">
        <h2 id="next-h" className="text-sm font-semibold">Next action</h2>
        {dnc ? (
          <p className="mt-2"><span className="font-semibold">Don&apos;t contact.</span> {rel.data?.dnc_reason ? `Reason: ${rel.data.dnc_reason}. ` : ""}Only a brand owner can lift this.</p>
        ) : actions.length === 0 ? (
          <p className="mt-2"><span className="font-semibold">Add to a campaign.</span> Pick the product and offer before reaching out.</p>
        ) : (
          <ul className="mt-2 space-y-2">
            {actions.slice(0, 4).map((a) => (
              <li key={a.pid}><span className="font-semibold">{a.next.title}</span> <span className="opacity-80">· {productName.get(a.pid) ?? "product"}{a.stage ? ` (${STAGES[a.stage]})` : ""}</span><span className="block text-sm opacity-80">{a.next.detail}</span></li>
            ))}
          </ul>
        )}
      </section>

      <nav aria-label="Creator record" className="mt-6 flex flex-wrap gap-2 text-sm">
        {TABS.map(([key, label]) => (
          <Link key={key} href={`${base}?tab=${key}`} aria-current={key === tab ? "page" : undefined}
            className={`rounded-full border px-4 py-1.5 ${key === tab ? "border-[var(--accent)] bg-[var(--accent)] text-white" : "border-current/20 hover:bg-current/5"}`}>
            {label}
          </Link>
        ))}
      </nav>

      {tab === "overview" && (
        <div className="mt-6 grid gap-8 lg:grid-cols-2">
          <section>
            <h2 className="text-lg font-semibold">Why they fit</h2>
            {m0 ? (
              <>
                <p className="mt-1 text-sm opacity-80">
                  Latest match: {m0.score}/100 for {one((one(m0.creator_shortlists as unknown as { products: unknown } | null)?.products ?? null) as { name: string } | null)?.name ?? "a product"}
                </p>
                {breakdown && (
                  <ul className="mt-3 space-y-2 text-sm">
                    {(Object.keys(WEIGHTS) as Dimension[]).map((d) => (
                      <li key={d} className="grid grid-cols-[11rem_1fr_3.5rem] items-center gap-3">
                        <span>{DIMENSIONS[d]}</span>
                        <span className="h-2 rounded-full bg-current/10" aria-hidden="true"><span className="block h-2 rounded-full bg-[var(--accent)]" style={{ width: `${((breakdown[d] ?? 0) / WEIGHTS[d]) * 100}%` }} /></span>
                        <span className="text-right tabular-nums">{breakdown[d] ?? 0}/{WEIGHTS[d]}</span>
                      </li>
                    ))}
                  </ul>
                )}
                <ul className="mt-3 list-disc space-y-0.5 pl-5 text-sm">{(m0.reasons as string[]).map((r, i) => <li key={i}>{r}</li>)}</ul>
              </>
            ) : <p className="mt-2 text-sm opacity-80">Not ranked for a product yet.</p>}
            {c.bio && <p className="mt-4 text-sm"><span className="opacity-80">Bio (their words): </span>{c.bio}</p>}
          </section>
          <section>
            <h2 className="text-lg font-semibold">Campaigns</h2>
            {myCampaigns.length ? (
              <ul className="mt-2 space-y-1 text-sm">{myCampaigns.map((x) => <li key={x.id}><Link className="underline" href={`/app/${orgId}/creators/campaigns/${x.id}`}>{x.name}</Link> <span className="opacity-75">· {productName.get(x.product_id)} · {x.status}</span></li>)}</ul>
            ) : <p className="mt-2 text-sm opacity-80">Not in a campaign yet.</p>}
            {!dnc && otherCampaigns.length > 0 && (
              <ActionForm action={addToCampaign.bind(null, orgId, base)} className="mt-3 flex flex-wrap items-end gap-2 text-sm">
                <input type="hidden" name="creator_id" value={creatorId} />
                <select name="campaign_id" required defaultValue="" aria-label="Campaign" className={`${inputClass} max-w-xs`}>
                  <option value="" disabled>Add to campaign…</option>
                  {otherCampaigns.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                </select>
                <button className="secondary-button">Add</button>
              </ActionForm>
            )}

            <h2 className="mt-8 text-lg font-semibold">How to reach them</h2>
            {contacts.filter((x) => !x.retired_at).length === 0 ? <p className="mt-1 text-sm opacity-80">No contact details yet.</p> : (
              <ul className="mt-2 space-y-1 text-sm">
                {contacts.filter((x) => !x.retired_at).map((x) => (
                  <li key={x.id} className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{CONTACT_CHANNELS[x.channel]}:</span> {x.value}
                    <span className="text-xs opacity-75">({x.source === "creator_bio" ? "from their bio" : x.source === "creator_shared" ? "they shared it" : "added by you"})</span>
                    <ActionForm action={retireContact.bind(null, orgId, creatorId, x.id)}><button className="text-xs underline opacity-80">Remove</button></ActionForm>
                  </li>
                ))}
              </ul>
            )}
            <ActionForm action={addContact.bind(null, orgId, creatorId)} className="mt-3 grid gap-2 text-sm sm:grid-cols-3">
              <select name="channel" defaultValue="email" aria-label="Channel" className={inputClass}>
                {Object.entries(CONTACT_CHANNELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
              <input name="value" required maxLength={200} placeholder="maya@studio.com / @maya / +1 415…" aria-label="Contact" className={inputClass} />
              <select name="source" defaultValue="creator_bio" aria-label="Where it came from" className={inputClass}>
                <option value="creator_bio">From their bio</option><option value="creator_shared">They shared it</option><option value="brand_entered">Other (added by me)</option>
              </select>
              <div className="sm:col-span-3"><button className="secondary-button">Save contact</button>
                <span className="ml-2 text-xs opacity-75">Only business contacts the creator made public or gave you.</span></div>
            </ActionForm>

            <h2 className="mt-8 text-lg font-semibold">Relationship</h2>
            <ActionForm action={updateRelationship.bind(null, orgId, creatorId)} className="mt-2 space-y-3 text-sm">
              <label className="flex flex-col gap-1"><span className="font-medium">Status</span>
                <select name="status" defaultValue={status} className={inputClass}>
                  {Object.entries(REL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select></label>
              <label className="flex flex-col gap-1"><span className="font-medium">Do-not-contact reason (if that status)</span>
                <input name="dnc_reason" maxLength={500} defaultValue={rel.data?.dnc_reason ?? ""} placeholder="Asked us not to contact them" className={inputClass} /></label>
              <label className="flex flex-col gap-1"><span className="font-medium">Preferences they told you</span>
                <textarea name="preferences" rows={2} maxLength={2000} defaultValue={rel.data?.preferences ?? ""} placeholder="Prefers flat fee; films on weekends" className={inputClass} /></label>
              <label className="flex flex-col gap-1"><span className="font-medium">Restrictions</span>
                <textarea name="restrictions" rows={2} maxLength={2000} defaultValue={rel.data?.restrictions ?? ""} placeholder="Allergic to fragrance; no contact by email" className={inputClass} /></label>
              <p className="text-xs opacity-75">Only write what the creator actually shared. Only a brand owner can lift do-not-contact.</p>
              <button className="primary-button">Save</button>
            </ActionForm>
          </section>
        </div>
      )}

      {tab === "conversation" && (
        <section className="mt-6">
          <AutoRefresh active={writing} />
          {sp.approved === "1" && <p className="mb-4 rounded-lg border border-emerald-600/40 bg-emerald-600/10 px-4 py-2 text-sm">Approved. Copy it, send it yourself, then press &ldquo;I sent it&rdquo;.</p>}
          {sp.sent === "1" && <p className="mb-4 rounded-lg border border-emerald-600/40 bg-emerald-600/10 px-4 py-2 text-sm">Recorded as sent.</p>}
          <h2 className="text-lg font-semibold">Invitation writer</h2>
          <OutreachWriter
            orgId={orgId} creatorId={creatorId} handle={c.handle} dnc={dnc} campaigns={myCampaigns}
            drafts={drafts} approvals={(approvals.data ?? []) as ApprovalRow[]}
            contacted={new Set(ev.filter((e) => ["invited", "replied", "accepted", "sample_sent", "sample_delivered", "posted", "measured"].includes(e.stage)).map((e) => e.product_id))}
            sentApprovals={new Set(msgs.filter((m) => m.approval_id).map((m) => m.approval_id as string))}
            contacts={contacts} emailOn={emailOn} sends={sends}
          />

          {followUps.some((r) => r.suggestion || r.drafts.some((d) => !d.dismissed_at)) && (
            <>
              <h2 className="mt-10 text-lg font-semibold">Suggested follow-ups</h2>
              <AutoRefresh active={followUps.some((r) => r.drafts.some((d) => d.status === "pending" || d.status === "running"))} />
              <div className="mt-4 space-y-3">
                {followUps.map((r) => (
                  <FollowUpCard now={nowMs} key={r.product_id} orgId={orgId} row={r} back={`${base}?tab=conversation`} showCreator={false}
                    approvals={((approvals.data ?? []) as unknown as PairApproval[]).map((a) => ({ ...a, creator_id: creatorId }))}
                    sent={new Set(msgs.filter((m) => m.approval_id).map((m) => m.approval_id as string))}
                    contacts={contacts} emailOn={emailOn} sends={sends} />
                ))}
              </div>
            </>
          )}

          <h2 className="mt-10 text-lg font-semibold">Inbox</h2>
          <p className="mt-1 text-sm opacity-80">Paste what @{c.handle} wrote. Meravo sorts it, suggests an answer within your campaign&apos;s limits, and flags anything a person should decide. Opt-outs go straight to do-not-contact.</p>
          <InboxSection
            orgId={orgId} creatorId={creatorId} handle={c.handle} dnc={dnc}
            products={[...productIds].map((id) => ({ id, name: productName.get(id) ?? "Product" }))}
            inbound={msgs.filter((m) => m.direction === "in") as InboundRow[]} suggestions={suggestions}
            stageOf={new Map([...cur.values()].map((e) => [e.product_id, e.stage as string]))}
          />

          <h2 className="mt-10 text-lg font-semibold">History</h2>
          <p className="mt-1 text-sm opacity-80">Messages sent and received, and every recorded step.</p>
          <ol className="mt-4 space-y-3 text-sm">
            {[
              ...msgs.map((m) => ({ at: m.sent_at, kind: m.direction === "out" ? ("sent" as const) : ("received" as const), product: m.product_id, text: m.body, meta: `${m.kind.replace("_", "-")} · ${m.channel.replace(/_/g, " ")} · ${m.status}` })),
              ...ev.map((e) => ({ at: e.created_at, kind: "step" as const, product: e.product_id, text: `${STAGES[e.stage as Stage]}${e.note ? ` · “${e.note}”` : ""}`, meta: "" })),
            ].sort((a, b) => b.at.localeCompare(a.at)).map((x, i) => (
              <li key={i} className={`rounded-lg border p-3 ${x.kind === "step" ? "border-current/15" : "border-[var(--accent)]/40"}`}>
                <p className="text-xs opacity-75">{when(x.at)} · {productName.get(x.product) ?? "product"} · {x.kind === "sent" ? "You sent" : x.kind === "received" ? "They wrote" : "Step"}{x.meta ? ` · ${x.meta}` : ""}</p>
                <p className="mt-1 whitespace-pre-wrap">{x.text}</p>
              </li>
            ))}
          </ol>
          {msgs.length === 0 && ev.length === 0 && <p className="mt-3 text-sm opacity-80">Nothing yet.</p>}
        </section>
      )}

      {tab === "samples" && (
        <section className="mt-6">
          <h2 className="text-lg font-semibold">Products & samples</h2>
          <p className="mt-1 max-w-3xl text-sm opacity-80">
            One sample per creator and product, ever: Meravo refuses a second shipment. A brand owner approves each sample, within the campaign&apos;s
            cap and budget. Addresses stay in TikTok Shop or your store; Meravo only keeps the order ID and status.
          </p>
          {samples.length === 0 ? <p className="mt-3 text-sm opacity-80">No samples yet.</p> : (
            <div className="mt-4 space-y-3">
              {samples.map((x) => (
                <SampleCard key={x.id} orgId={orgId} sample={x} stock={stock.get(x.product_id) ?? null} shopify={{ connected: shop.connected, order: shop.bySample.get(x.id) ?? null, emails: shop.emailsByCreator.get(x.creator_id) ?? [] }} isOwner={isOwner} back={`${base}?tab=samples`}
                  title={`${productName.get(x.product_id) ?? "Product"}${x.campaign_id ? ` · ${(campaigns.data ?? []).find((k) => k.id === x.campaign_id)?.name ?? "campaign"}` : ""}`}
                  events={((sampleEvents ?? []) as SampleEventRow[]).filter((e) => e.sample_id === x.id).reverse()} />
              ))}
            </div>
          )}
          {!dnc && (
            <details className="mt-5 rounded-xl border border-current/15 p-4" open={samples.length === 0}>
              <summary className="cursor-pointer font-medium">Request a sample</summary>
              <ActionForm action={requestSample.bind(null, orgId, creatorId)} className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
                <label className="flex flex-col gap-1"><span className="font-medium">Product</span>
                  <select name="product_id" required defaultValue={myCampaigns[0]?.product_id ?? ""} className={inputClass}>
                    <option value="" disabled>Choose…</option>
                    {(products.data ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select></label>
                <label className="flex flex-col gap-1"><span className="font-medium">Campaign (counts against its cap and budget)</span>
                  <select name="campaign_id" defaultValue={myCampaigns[0]?.id ?? ""} className={inputClass}>
                    <option value="">None</option>
                    {myCampaigns.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}
                  </select></label>
                <label className="flex flex-col gap-1 sm:col-span-2"><span className="font-medium">How it&apos;s sent</span>
                  <select name="path" defaultValue="tiktok_native" className={inputClass}>
                    <option value="tiktok_native">TikTok Shop sample: the creator applied in TikTok (TikTok makes the order)</option>
                    <option value="gifted">Gifted: you send it from your own store or warehouse</option>
                  </select></label>
                <label className="flex flex-col gap-1"><span className="font-medium">SKU or variant (optional)</span><input name="sku" maxLength={100} className={inputClass} /></label>
                <label className="flex flex-col gap-1"><span className="font-medium">Quantity</span><input name="quantity" defaultValue="1" inputMode="numeric" className={inputClass} /></label>
                <label className="flex flex-col gap-1"><span className="font-medium">Product cost ($)</span><input name="product_cost_usd" inputMode="decimal" placeholder="8.50" className={inputClass} /></label>
                <label className="flex flex-col gap-1"><span className="font-medium">Shipping cost ($)</span><input name="shipping_cost_usd" inputMode="decimal" placeholder="5.00" className={inputClass} /></label>
                <label className="flex flex-col gap-1"><span className="font-medium">Who ships it (optional)</span><input name="fulfillment_owner" maxLength={100} placeholder="Our 3PL / TikTok" className={inputClass} /></label>
                <label className="flex flex-col gap-1"><span className="font-medium">Note (optional, no addresses)</span><input name="note" maxLength={500} className={inputClass} /></label>
                <div className="sm:col-span-2"><button className="primary-button">Request sample</button></div>
              </ActionForm>
            </details>
          )}
        </section>
      )}

      {tab === "briefs" && (
        <section className="mt-6">
          <h2 className="text-lg font-semibold">Creative briefs</h2>
          {(approvals.data ?? []).length === 0 ? <p className="mt-2 text-sm opacity-80">No approved brief yet. Approve an invitation on the Conversation tab.</p> : (
            <ul className="mt-3 space-y-4 text-sm">
              {(approvals.data ?? []).filter((a, i, all) => all.findIndex((b) => b.product_id === a.product_id) === i).map((a) => (
                <li key={a.product_id} className="rounded-lg border border-current/15 p-4">
                  <p className="font-medium">{productName.get(a.product_id)}</p>
                  <p className="text-xs opacity-75">Approved {when(a.created_at)}</p>
                  <pre className="mt-2 whitespace-pre-wrap font-sans">{a.brief}</pre>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {tab === "performance" && (
        <section className="mt-6">
          <h2 className="text-lg font-semibold">Performance</h2>
          {results?.rows[0] && <div className="mt-3"><ResultPanel r={results.rows[0].result} /></div>}
          <p className="mt-2 text-xs opacity-75">
            Sales come from your latest TikTok Shop video export, matched by their username ({usd(totalGmv)} from {fmt(totalViews)} views).
            {results && !results.feeSet ? " Your TikTok Shop fee % isn't set, so shop fees count as $0 (Economics tab)." : ""}
          </p>

          <h3 className="mt-8 font-semibold">Payments to @{c.handle}</h3>
          {(payRows ?? []).length > 0 && (
            <ul className="mt-2 space-y-1 text-sm">
              {(payRows ?? []).map((x, i) => <li key={i}>{x.paid_on} · {String(x.kind).replace("_", " ")} · {usd(Number(x.amount_usd))}{x.note ? ` · ${x.note}` : ""}</li>)}
            </ul>
          )}
          <ActionForm action={recordPayment.bind(null, orgId, creatorId)} className="mt-3 grid gap-2 text-sm sm:grid-cols-4">
            <label className="flex flex-col gap-1"><span className="opacity-80">For</span>
              <select name="kind" defaultValue="flat_fee" className={inputClass}>
                <option value="flat_fee">Flat fee</option><option value="bonus">Bonus</option><option value="amplification">Paid boost (Spark Ads etc.)</option>
                <option value="commission">Commission actually paid</option><option value="other">Other</option><option value="correction">Correction (can be negative)</option>
              </select></label>
            <label className="flex flex-col gap-1"><span className="opacity-80">Amount ($)</span><input name="amount_usd" required inputMode="decimal" className={inputClass} /></label>
            <label className="flex flex-col gap-1"><span className="opacity-80">Paid on</span><input name="paid_on" type="date" className={inputClass} /></label>
            <label className="flex flex-col gap-1"><span className="opacity-80">Campaign</span>
              <select name="campaign_id" defaultValue={myCampaigns[0]?.id ?? ""} className={inputClass}><option value="">None</option>{myCampaigns.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}</select></label>
            <label className="flex flex-col gap-1 sm:col-span-3"><span className="opacity-80">Note (optional)</span><input name="note" maxLength={300} className={inputClass} /></label>
            <div className="self-end"><button className="secondary-button">Record payment</button></div>
          </ActionForm>
          <p className="mt-1 text-xs opacity-75">Payments can&apos;t be edited or deleted: fix a mistake with a correction line.</p>
          <h3 className="mt-6 font-semibold">Posted videos</h3>
          {(posts.data ?? []).length === 0 ? <p className="mt-1 text-sm opacity-80">No posted links yet.</p> : (
            <ul className="mt-2 space-y-1 text-sm">
              {(posts.data ?? []).map((p) => {
                const ch = (checks ?? []).find((x) => x.post_id === p.id && x.status === "completed");
                return <li key={p.id}><a className="break-all underline" href={p.url} target="_blank" rel="noopener noreferrer nofollow">{p.url}</a> <span className="opacity-80">· {productName.get(p.product_id)}{ch?.verdict ? ` · check: ${VERDICTS[ch.verdict as Verdict].label}` : ""}</span></li>;
              })}
            </ul>
          )}
          {sales.length > 0 && (
            <>
              <h3 className="mt-6 font-semibold">Their videos in your sales export</h3>
              <ul className="mt-2 space-y-1 text-sm">
                {sales.sort((a, b) => Number(b.gmv_usd) - Number(a.gmv_usd)).slice(0, 20).map((s) => (
                  <li key={s.video_ref}>{usd(Number(s.gmv_usd))} · {fmt(Number(s.views))} views <span className="opacity-75">· {(s.caption ?? "").slice(0, 80)}</span></li>
                ))}
              </ul>
            </>
          )}
        </section>
      )}
    </>
  );
}

export default function CreatorPage(props: PageProps<"/app/[orgId]/creators/people/[creatorId]">) {
  return (
    <main id="workspace-content" tabIndex={-1} className="workspace-page">
      <Suspense fallback={<p className="opacity-70">Loading creator…</p>}>
        <Creator params={props.params} searchParams={props.searchParams} />
      </Suspense>
    </main>
  );
}
