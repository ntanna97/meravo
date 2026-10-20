import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { ActionForm } from "@/components/action-form";
import { inputClass } from "@/lib/ui";
import { STAGES, type Stage } from "@/lib/creators/match";
import { FUNNEL, funnel, latest, nextAction, type PairEvent } from "@/lib/creators/crm";
import { COMMITTED, type SampleStatus } from "@/lib/creators/samples";
import { addToCampaign, updateCampaign } from "../../crm-actions";

export const metadata = { title: "Campaign · Meravo" };

const money = (n: number | null) => (n === null ? "–" : new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 2 }).format(n));
const pct = (n: number | null) => (n === null ? "–" : `${Number(n)}%`);
const one = <T,>(x: T | T[] | null): T | null => (Array.isArray(x) ? (x[0] ?? null) : x);

async function Campaign({ params, searchParams }: { params: Promise<{ orgId: string; campaignId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { orgId, campaignId } = await params;
  const sp = await searchParams;
  const supabase = await createClient();
  const { data: c } = await supabase
    .from("affiliate_campaigns")
    .select("id, name, objective, status, product_id, hypothesis_id, commission_pct, max_commission_pct, flat_fee_usd, max_flat_fee_usd, sample_cap, sample_budget_usd, created_at, products(name), creative_hypotheses(title)")
    .eq("id", campaignId).eq("org_id", orgId).maybeSingle();
  if (!c) notFound();
  const [{ data: members }, { data: creators }, { data: rels }, { data: events }, { data: approvals }, { data: posts }, { data: campSamples }] = await Promise.all([
    supabase.from("campaign_creators").select("creator_id, created_at").eq("campaign_id", campaignId),
    supabase.from("brand_creators").select("id, handle, display_name, followers").eq("org_id", orgId).order("handle").limit(1000),
    supabase.from("creator_relationships").select("creator_id, status").eq("org_id", orgId).limit(5000),
    supabase.from("creator_pipeline_events").select("creator_id, product_id, stage, created_at").eq("org_id", orgId).eq("product_id", c.product_id).order("seq", { ascending: false }).limit(5000),
    supabase.from("creator_outreach_approvals").select("creator_id").eq("org_id", orgId).eq("product_id", c.product_id),
    supabase.from("creator_posts").select("creator_id").eq("org_id", orgId).eq("product_id", c.product_id),
    supabase.from("sample_requests").select("status, product_cost_usd, shipping_cost_usd").eq("campaign_id", campaignId),
  ]);
  const memberIds = new Set((members ?? []).map((m) => m.creator_id as string));
  const dnc = new Set((rels ?? []).filter((r) => r.status === "do_not_contact").map((r) => r.creator_id as string));
  const ev = ((events ?? []) as PairEvent[]).filter((e) => memberIds.has(e.creator_id));
  const cur = latest(ev);
  const f = funnel(ev);
  const committed = (campSamples ?? []).filter((x) => COMMITTED.includes(x.status as SampleStatus));
  const samples = committed.length;
  const sampleSpend = committed.reduce((a, x) => a + Number(x.product_cost_usd) + Number(x.shipping_cost_usd), 0);
  const approved = new Set((approvals ?? []).map((a) => a.creator_id as string));
  const posted = new Set((posts ?? []).map((p) => p.creator_id as string));
  const byId = new Map((creators ?? []).map((x) => [x.id as string, x]));
  const addable = (creators ?? []).filter((x) => !memberIds.has(x.id) && !dnc.has(x.id));
  const now = new Date().toISOString();
  const product = one(c.products as unknown as { name: string } | null);
  const idea = one(c.creative_hypotheses as unknown as { title: string } | null);
  const back = `/app/${orgId}/creators/campaigns/${campaignId}`;

  return (
    <>
      <p className="text-sm opacity-80"><Link href={`/app/${orgId}/creators`} className="underline">← Affiliate operations</Link></p>
      <h1 className="mt-3 text-3xl font-semibold tracking-tight">{c.name}</h1>
      <p className="mt-1 text-sm opacity-80">
        {product?.name}{idea ? ` · idea: ${idea.title}` : ""} · <span className="font-medium">{c.status}</span>
      </p>
      {c.objective && <p className="mt-2 max-w-3xl">{c.objective}</p>}
      {sp.saved === "1" && <p className="mt-4 rounded-lg border border-emerald-600/40 bg-emerald-600/10 px-4 py-2 text-sm">Saved.</p>}
      {sp.added && <p className="mt-4 rounded-lg border border-emerald-600/40 bg-emerald-600/10 px-4 py-2 text-sm">Added {String(sp.added)} creator(s).</p>}

      <dl className="mt-6 grid gap-3 text-sm sm:grid-cols-3">
        <div className="rounded-xl border border-current/15 p-4"><dt className="opacity-80">Commission offered / most</dt><dd className="mt-1 text-lg font-semibold">{pct(c.commission_pct)} / {pct(c.max_commission_pct)}</dd></div>
        <div className="rounded-xl border border-current/15 p-4"><dt className="opacity-80">Flat fee offered / highest</dt><dd className="mt-1 text-lg font-semibold">{money(c.flat_fee_usd)} / {money(c.max_flat_fee_usd)}</dd></div>
        <div className="rounded-xl border border-current/15 p-4"><dt className="opacity-80">Samples sent / cap</dt><dd className={`mt-1 text-lg font-semibold ${c.sample_cap !== null && samples >= c.sample_cap ? "text-red-800" : ""}`}>{samples} / {c.sample_cap ?? "no cap"}</dd><dd className="text-xs opacity-75">Spent {money(sampleSpend)} of {money(c.sample_budget_usd)} budget</dd></div>
      </dl>

      <section className="mt-8">
        <h2 className="text-lg font-semibold">Funnel</h2>
        <p className="mt-1 text-sm">
          {FUNNEL.map((s, i) => <span key={s.key}>{i > 0 && " → "}{s.label} <span className="font-semibold">{f[s.key]}</span></span>)}
        </p>
      </section>

      <section className="mt-8">
        <h2 className="text-lg font-semibold">Creators in this campaign</h2>
        {memberIds.size === 0 ? (
          <p className="mt-2 text-sm opacity-80">None yet. Add them below, or from a shortlist.</p>
        ) : (
          <ul className="mt-3 divide-y divide-current/10 rounded-xl border border-current/15 text-sm">
            {[...memberIds].map((id) => {
              const x = byId.get(id);
              const e = cur.get(`${id}|${c.product_id}`) ?? null;
              const na = nextAction({
                doNotContact: dnc.has(id), stage: (e?.stage as Stage) ?? null, stageAt: e?.created_at ?? null, now,
                hasApproval: approved.has(id), hasPost: posted.has(id), check: null, inCampaign: true,
              });
              return (
                <li key={id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                  <span>
                    <Link href={`/app/${orgId}/creators/people/${id}`} className="font-medium underline">@{x?.handle ?? "creator"}</Link>
                    <span className="opacity-80"> · {e ? STAGES[e.stage as Stage] : "Not contacted"}</span>
                    {dnc.has(id) && <span className="ml-2 font-semibold text-red-800">Do not contact</span>}
                  </span>
                  <span className="text-right"><span className="font-medium">{na.title}</span><span className="block text-xs opacity-75">{na.detail}</span>
                    {!dnc.has(id) && <Link className="text-xs underline" href={`/app/${orgId}/creators/people/${id}?tab=conversation`}>Write or send invitation</Link>}</span>
                </li>
              );
            })}
          </ul>
        )}
        {addable.length > 0 && (
          <details className="mt-3 rounded-xl border border-current/15 p-4">
            <summary className="cursor-pointer font-medium">Add creators</summary>
            <ActionForm action={addToCampaign.bind(null, orgId, back)} className="mt-3 text-sm">
              <input type="hidden" name="campaign_id" value={campaignId} />
              <div className="grid max-h-80 gap-1 overflow-y-auto sm:grid-cols-2">
                {addable.map((x) => (
                  <label key={x.id} className="flex items-center gap-2 rounded px-2 py-1 hover:bg-current/5">
                    <input type="checkbox" name="creator_id" value={x.id} />
                    <span>@{x.handle}{x.display_name ? <span className="opacity-75"> · {x.display_name}</span> : null}</span>
                  </label>
                ))}
              </div>
              <button className="primary-button mt-3">Add selected</button>
              <p className="mt-2 text-xs opacity-75">Creators on your do-not-contact list aren&apos;t shown.</p>
            </ActionForm>
          </details>
        )}
      </section>

      <details className="mt-10 rounded-xl border border-current/15 p-4">
        <summary className="cursor-pointer font-medium">Edit campaign and terms</summary>
        <ActionForm action={updateCampaign.bind(null, orgId, campaignId)} className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
          <label className="flex flex-col gap-1 sm:col-span-2"><span className="font-medium">Name</span><input name="name" required maxLength={120} defaultValue={c.name} className={inputClass} /></label>
          <label className="flex flex-col gap-1 sm:col-span-2"><span className="font-medium">Goal</span><input name="objective" maxLength={1000} defaultValue={c.objective ?? ""} className={inputClass} /></label>
          <label className="flex flex-col gap-1"><span className="font-medium">Commission you offer (%)</span><input name="commission_pct" defaultValue={c.commission_pct ?? ""} className={inputClass} /></label>
          <label className="flex flex-col gap-1"><span className="font-medium">Most you&apos;d go to (%)</span><input name="max_commission_pct" defaultValue={c.max_commission_pct ?? ""} className={inputClass} /></label>
          <label className="flex flex-col gap-1"><span className="font-medium">Flat fee you offer ($)</span><input name="flat_fee_usd" defaultValue={c.flat_fee_usd ?? ""} className={inputClass} /></label>
          <label className="flex flex-col gap-1"><span className="font-medium">Highest fee ($)</span><input name="max_flat_fee_usd" defaultValue={c.max_flat_fee_usd ?? ""} className={inputClass} /></label>
          <label className="flex flex-col gap-1"><span className="font-medium">Most samples to send</span><input name="sample_cap" defaultValue={c.sample_cap ?? ""} className={inputClass} /></label>
          <label className="flex flex-col gap-1"><span className="font-medium">Sample budget ($)</span><input name="sample_budget_usd" defaultValue={c.sample_budget_usd ?? ""} className={inputClass} /></label>
          <label className="flex flex-col gap-1"><span className="font-medium">Status</span>
            <select name="status" defaultValue={c.status} className={inputClass}><option value="active">Active</option><option value="paused">Paused</option><option value="ended">Ended</option></select></label>
          <div className="sm:col-span-2"><button className="primary-button">Save</button></div>
        </ActionForm>
      </details>
    </>
  );
}

export default function CampaignPage(props: PageProps<"/app/[orgId]/creators/campaigns/[campaignId]">) {
  return (
    <main id="workspace-content" tabIndex={-1} className="workspace-page">
      <Suspense fallback={<p className="opacity-70">Loading campaign…</p>}>
        <Campaign params={props.params} searchParams={props.searchParams} />
      </Suspense>
    </main>
  );
}
