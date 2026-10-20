import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { BrandTabs } from "@/components/brand-tabs";
import { ActionForm } from "@/components/action-form";
import { EmptyState } from "@/components/empty-state";
import { Icon } from "@/components/identity";
import { inputClass } from "@/lib/ui";
import { STAGES, type Stage } from "@/lib/creators/match";
import { attention, FUNNEL, funnel, headline, latest, type AttentionItem, type PairEvent } from "@/lib/creators/crm";
import { createCampaign } from "./crm-actions";
import { loadFollowUps } from "./follow-up-data";

export const metadata = { title: "Creator partnerships · Meravo" };

const one = <T,>(x: T | T[] | null): T | null => (Array.isArray(x) ? (x[0] ?? null) : x);
const short = (s: string) => new Date(s).toLocaleDateString("en-US", { month: "short", day: "numeric" });
const ICON: Record<AttentionItem["icon"], string> = { send: "→", reply: "↩", box: "▢", truck: "⇢", chat: "…", video: "▶", alert: "!", check: "✓" };
const REL: Record<string, string> = { prospect: "Prospect", active: "Active", paused: "Paused", do_not_contact: "Do not contact" };

async function Dashboard({ params }: { params: Promise<{ orgId: string }> }) {
  const { orgId } = await params;
  const supabase = await createClient();
  const [org, events, approvals, posts, checks, rels, campaigns, members, creators, lists, products, ideas, decisions, samples] = await Promise.all([
    supabase.from("organizations").select("id, name").eq("id", orgId).maybeSingle(),
    supabase.from("creator_pipeline_events").select("creator_id, product_id, stage, created_at").eq("org_id", orgId).order("seq", { ascending: false }).limit(5000),
    supabase.from("creator_outreach_approvals").select("creator_id, product_id").eq("org_id", orgId).limit(2000),
    supabase.from("creator_posts").select("id, creator_id, product_id").eq("org_id", orgId).limit(2000),
    supabase.from("post_checks").select("post_id, status, verdict, created_at").eq("org_id", orgId).eq("status", "completed").order("created_at", { ascending: false }).limit(2000),
    supabase.from("creator_relationships").select("creator_id, status, updated_at").eq("org_id", orgId).limit(5000),
    supabase.from("affiliate_campaigns").select("id, name, status, product_id, commission_pct, sample_cap, created_at, products(name)").eq("org_id", orgId).order("created_at", { ascending: false }).limit(100),
    supabase.from("campaign_creators").select("campaign_id, creator_id").eq("org_id", orgId).limit(5000),
    supabase.from("brand_creators").select("id, handle, display_name, followers").eq("org_id", orgId).order("refreshed_at", { ascending: false }).limit(500),
    supabase.from("creator_shortlists").select("id, status, matched, created_at, products(name), creative_hypotheses(title)").eq("org_id", orgId).order("created_at", { ascending: false }).limit(30),
    supabase.from("products").select("id, name").eq("org_id", orgId).order("name").limit(200),
    supabase.from("creative_hypotheses").select("id, title, product_id").eq("org_id", orgId).order("created_at", { ascending: false }).limit(300),
    supabase.from("hypothesis_decisions").select("hypothesis_id, decision").eq("org_id", orgId).order("seq", { ascending: false }).limit(2000),
    supabase.from("sample_requests").select("creator_id, product_id, status").eq("org_id", orgId).limit(3000),
  ]);
  if (!org.data) notFound();
  const followUps = (await loadFollowUps(supabase, orgId)).filter((r) => r.suggestion && !r.drafts.some((d) => d.trigger_key === r.suggestion!.trigger_key)).length;

  const ev = (events.data ?? []) as PairEvent[];
  const pairOfPost = new Map((posts.data ?? []).map((p) => [p.id as string, `${p.creator_id}|${p.product_id}`]));
  const checkByPair = new Map<string, "pass" | "check" | "fix" | "take_down">();
  for (const c of checks.data ?? []) {
    const k = pairOfPost.get(c.post_id);
    if (k && !checkByPair.has(k) && c.verdict) checkByPair.set(k, c.verdict);
  }
  const dnc = new Set((rels.data ?? []).filter((r) => r.status === "do_not_contact").map((r) => r.creator_id as string));
  const items = attention({
    now: new Date().toISOString(), events: ev,
    approved: new Set((approvals.data ?? []).map((a) => `${a.creator_id}|${a.product_id}`)),
    posts: new Set(pairOfPost.values()), checks: checkByPair, doNotContact: dnc, samples: samples.data ?? [],
  });
  const f = funnel(ev);
  const h = headline(ev);
  const top = Math.max(1, f.contacted);
  const cur = latest(ev);
  const handle = new Map((creators.data ?? []).map((c) => [c.id as string, c.handle as string]));
  const relOf = new Map((rels.data ?? []).map((r) => [r.creator_id as string, r.status as string]));
  const memberCount = new Map<string, number>();
  for (const m of members.data ?? []) memberCount.set(m.campaign_id, (memberCount.get(m.campaign_id) ?? 0) + 1);
  const stageOfCreator = new Map<string, PairEvent>();
  for (const e of cur.values()) {
    const prev = stageOfCreator.get(e.creator_id);
    if (!prev || e.created_at > prev.created_at) stageOfCreator.set(e.creator_id, e);
  }
  const decided = new Map<string, string>();
  for (const d of decisions.data ?? []) if (!decided.has(d.hypothesis_id)) decided.set(d.hypothesis_id, d.decision);
  const approvedIdeas = (ideas.data ?? []).filter((i) => decided.get(i.id) === "approve");
  const firstPair = (it: AttentionItem) => it.pairs[0]?.split("|")[0];
  const known = (creators.data ?? []).filter((c) => relOf.has(c.id));

  return (
    <>
      <BrandTabs orgId={orgId} orgName={org.data.name} active="creators" />
      <h1 className="mt-6 text-3xl font-semibold tracking-tight">Affiliate operations</h1>
      <p className="mt-2 max-w-3xl text-sm opacity-80">
        One record per creator, from first discovery to their tenth video. Meravo drafts and tracks; you approve and send. Nothing goes to a
        creator without you.
      </p>
      <p className="mt-3 flex flex-wrap gap-2 text-sm">
        <Link href={`/app/${orgId}/creators/inbox`} className="secondary-button">Creator inbox</Link>
        <Link href={`/app/${orgId}/creators/samples`} className="secondary-button">Samples</Link>
        <Link href={`/app/${orgId}/creators/follow-ups`} className="secondary-button">Follow-ups</Link>
        <Link href={`/app/${orgId}/creators/results`} className="secondary-button">Creator results</Link>
        <Link href={`/app/${orgId}/creators/email`} className="secondary-button">Email settings</Link>
      </p>

      <div className="metric-grid mt-6" aria-label="Creator partnerships at a glance">
        {[
          { label: "Creators contacted", value: h.contacted, hint: "Invited about at least one product", icon: "creators" },
          { label: "Samples delivered", value: h.delivered, hint: "Creators who have your product", icon: "products" },
          { label: "Creators posted", value: h.posted, hint: "Published content for you", icon: "library" },
          { label: "Active campaigns", value: (campaigns.data ?? []).filter((c) => c.status === "active").length, hint: "Product + offer + budget", icon: "tests" },
        ].map((m) => (
          <div className="metric" key={m.label}>
            <span className="metric-top"><Icon name={m.icon} />{m.label}</span>
            <strong>{m.value}</strong>
            <small>{m.hint}</small>
          </div>
        ))}
      </div>

      <div className="mt-10 grid gap-10 lg:grid-cols-2">
        <section aria-labelledby="pipeline-h">
          <h2 id="pipeline-h" className="text-lg font-semibold">Partnership pipeline</h2>
          <p className="mt-1 text-sm opacity-80">Creator × product pairs that ever reached each step.</p>
          <ul className="mt-4 space-y-3">
            {FUNNEL.map((s) => (
              <li key={s.key} className="grid grid-cols-[9.5rem_1fr_3rem] items-center gap-3 text-sm">
                <span>{s.label}</span>
                <span className="h-3 rounded-full bg-current/10" aria-hidden="true">
                  <span className="block h-3 rounded-full bg-[var(--accent)]" style={{ width: `${(f[s.key] / top) * 100}%` }} />
                </span>
                <span className="text-right font-semibold tabular-nums">{f[s.key]}</span>
              </li>
            ))}
          </ul>
          {f.contacted > 0 && (
            <p className="mt-3 text-xs opacity-75">
              Reply rate {Math.round((f.replied / f.contacted) * 100)}% · accepted {f.replied ? Math.round((f.accepted / f.replied) * 100) : 0}% of replies ·
              published {f.delivered ? Math.round((f.published / f.delivered) * 100) : 0}% of delivered samples
            </p>
          )}
        </section>

        <section aria-labelledby="attention-h">
          <h2 id="attention-h" className="text-lg font-semibold">Requires attention</h2>
          {followUps > 0 && (
            <p className="mt-2 text-sm"><Link className="font-medium underline" href={`/app/${orgId}/creators/follow-ups`}>{followUps} follow-up{followUps === 1 ? "" : "s"} suggested</Link> <span className="opacity-80">· from real events like deliveries and new posts</span></p>
          )}
          {items.length === 0 && followUps === 0 ? (
            <p className="mt-3 text-sm opacity-80">Nothing waiting on you.</p>
          ) : (
            <ul className="mt-3 divide-y divide-current/10">
              {items.map((it) => (
                <li key={it.key} className="flex gap-3 py-3">
                  <span aria-hidden="true" className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-current/20 text-sm">{ICON[it.icon]}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">{it.title}</span>
                    <span className="block text-sm opacity-80">{it.detail}</span>
                    <span className="mt-1 block text-sm">
                      {it.pairs.slice(0, 6).map((p, i) => {
                        const c = p.split("|")[0];
                        return <span key={p}>{i > 0 && " · "}<Link className="underline" href={`/app/${orgId}/creators/people/${c}`}>@{handle.get(c) ?? "creator"}</Link></span>;
                      })}
                      {it.pairs.length > 6 && <span className="opacity-70"> and {it.pairs.length - 6} more</span>}
                    </span>
                  </span>
                  {firstPair(it) && <Link href={`/app/${orgId}/creators/people/${firstPair(it)}`} className="secondary-button self-start">Open</Link>}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section className="mt-12" aria-labelledby="campaigns-h">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h2 id="campaigns-h" className="text-lg font-semibold">Campaigns</h2>
        </div>
        {(campaigns.data ?? []).length > 0 && (
          <ul className="mt-3 divide-y divide-current/10 rounded-xl border border-current/15 text-sm">
            {(campaigns.data ?? []).map((c) => (
              <li key={c.id}>
                <Link href={`/app/${orgId}/creators/campaigns/${c.id}`} className="flex flex-wrap justify-between gap-2 px-4 py-3 hover:bg-current/5">
                  <span><span className="font-medium">{c.name}</span> <span className="opacity-75">· {one(c.products as unknown as { name: string } | null)?.name}</span></span>
                  <span className="opacity-80">
                    {memberCount.get(c.id) ?? 0} creators{c.commission_pct !== null ? ` · ${Number(c.commission_pct)}% commission` : ""} · {c.status}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
        <details className="mt-3 rounded-xl border border-current/15 p-4" open={(campaigns.data ?? []).length === 0}>
          <summary className="cursor-pointer font-medium">New campaign</summary>
          {(products.data ?? []).length === 0 ? (
            <p className="mt-3 text-sm">Add a product first. <Link className="underline" href={`/app/${orgId}/products`}>Products</Link></p>
          ) : (
            <ActionForm action={createCampaign.bind(null, orgId)} className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
              <label className="flex flex-col gap-1 sm:col-span-2"><span className="font-medium">Name</span>
                <input name="name" required maxLength={120} placeholder="Dew Drop: texture demos, November" className={inputClass} /></label>
              <label className="flex flex-col gap-1"><span className="font-medium">Product</span>
                <select name="product_id" required defaultValue="" className={inputClass}>
                  <option value="" disabled>Choose…</option>
                  {(products.data ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select></label>
              <label className="flex flex-col gap-1"><span className="font-medium">Approved idea (optional)</span>
                <select name="hypothesis_id" defaultValue="" className={inputClass}>
                  <option value="">None</option>
                  {approvedIdeas.map((i) => <option key={i.id} value={i.id}>{i.title}</option>)}
                </select></label>
              <label className="flex flex-col gap-1 sm:col-span-2"><span className="font-medium">Goal (optional)</span>
                <input name="objective" maxLength={1000} placeholder="10 creators posting texture demos by December" className={inputClass} /></label>
              <label className="flex flex-col gap-1"><span className="font-medium">Commission you offer (%)</span><input name="commission_pct" inputMode="decimal" placeholder="15" className={inputClass} /></label>
              <label className="flex flex-col gap-1"><span className="font-medium">Most you&apos;d go to (%)</span><input name="max_commission_pct" inputMode="decimal" placeholder="20" className={inputClass} /></label>
              <label className="flex flex-col gap-1"><span className="font-medium">Flat fee you offer ($)</span><input name="flat_fee_usd" inputMode="decimal" placeholder="0" className={inputClass} /></label>
              <label className="flex flex-col gap-1"><span className="font-medium">Highest fee ($)</span><input name="max_flat_fee_usd" inputMode="decimal" placeholder="150" className={inputClass} /></label>
              <label className="flex flex-col gap-1"><span className="font-medium">Most samples to send</span><input name="sample_cap" inputMode="numeric" placeholder="25" className={inputClass} /></label>
              <label className="flex flex-col gap-1"><span className="font-medium">Sample budget ($)</span><input name="sample_budget_usd" inputMode="decimal" placeholder="500" className={inputClass} /></label>
              <p className="text-xs opacity-75 sm:col-span-2">The &ldquo;most you&apos;d go to&rdquo; limits are what Meravo will never suggest going beyond in negotiations.</p>
              <div className="sm:col-span-2"><button className="primary-button">Create campaign</button></div>
            </ActionForm>
          )}
        </details>
      </section>

      <section className="mt-12" aria-labelledby="creators-h">
        <h2 id="creators-h" className="text-lg font-semibold">Creators</h2>
        {known.length === 0 ? (
          <EmptyState
            icon="creators"
            title="Find the right voice for your product."
            description="Collect videos in your library, approve a product idea, then click Find creators to rank creators for it."
            href={`/app/${orgId}/products`}
            action="Explore product ideas"
          />
        ) : (
          <div className="mt-3 overflow-x-auto rounded-xl border border-current/15">
            <table className="w-full min-w-[620px] text-left text-sm">
              <thead className="text-xs uppercase tracking-[0.1em] opacity-80">
                <tr><th className="px-4 py-2">Creator</th><th className="px-4 py-2">Relationship</th><th className="px-4 py-2">Latest step</th><th className="px-4 py-2">Followers</th></tr>
              </thead>
              <tbody className="divide-y divide-current/10">
                {known
                  .sort((a, b) => (stageOfCreator.get(b.id)?.created_at ?? "").localeCompare(stageOfCreator.get(a.id)?.created_at ?? ""))
                  .slice(0, 200)
                  .map((c) => {
                    const e = stageOfCreator.get(c.id);
                    const rel = relOf.get(c.id) ?? "prospect";
                    return (
                      <tr key={c.id}>
                        <td className="px-4 py-2"><Link className="font-medium underline" href={`/app/${orgId}/creators/people/${c.id}`}>@{c.handle}</Link>{c.display_name && <span className="opacity-75"> · {c.display_name}</span>}</td>
                        <td className={`px-4 py-2 ${rel === "do_not_contact" ? "font-semibold text-red-800" : ""}`}>{REL[rel]}</td>
                        <td className="px-4 py-2">{e ? `${STAGES[e.stage as Stage]} · ${short(e.created_at)}` : "Not contacted"}</td>
                        <td className="px-4 py-2 tabular-nums">{c.followers === null ? "–" : new Intl.NumberFormat("en-US", { notation: "compact" }).format(c.followers)}</td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="mt-12" aria-labelledby="shortlists-h">
        <h2 id="shortlists-h" className="text-lg font-semibold">Shortlists</h2>
        <p className="mt-1 text-sm opacity-80">On a product page, click <span className="font-medium">Find creators</span> under an approved idea to rank creators for it.</p>
        {(lists.data ?? []).length > 0 && (
          <ul className="mt-3 divide-y divide-current/10 rounded-xl border border-current/15 text-sm">
            {(lists.data ?? []).map((l) => (
              <li key={l.id}>
                <Link href={`/app/${orgId}/creators/${l.id}`} className="flex flex-wrap justify-between gap-2 px-4 py-3 hover:bg-current/5">
                  <span>{one(l.creative_hypotheses as unknown as { title: string } | null)?.title ?? "Idea"} <span className="opacity-75">· {one(l.products as unknown as { name: string } | null)?.name}</span></span>
                  <span className="opacity-80">{l.status === "completed" ? `${l.matched} creators` : l.status} · {short(l.created_at)}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

export default function CreatorsPage(props: PageProps<"/app/[orgId]/creators">) {
  return (
    <main id="workspace-content" tabIndex={-1} className="workspace-page">
      <Suspense fallback={<p className="opacity-70">Loading creator partnerships…</p>}>
        <Dashboard params={props.params} />
      </Suspense>
    </main>
  );
}
