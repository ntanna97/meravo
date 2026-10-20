import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { BrandTabs } from "@/components/brand-tabs";
import { buildFeed, type Facts, type FeedItem } from "@/lib/today";

export const metadata = { title: "Today · Meravo" };

const GROUPS: Record<FeedItem["group"], string> = {
  decide: "Needs your decision",
  fix: "Something didn't finish",
  do: "Waiting on you (outside Meravo)",
  improve: "Make results better",
};
const iso = (d: Date) => d.toISOString().slice(0, 10);

async function Today({ params }: { params: Promise<{ orgId: string }> }) {
  const { orgId } = await params;
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  const now = new Date();
  const today = iso(now);
  const since90 = iso(new Date(now.getTime() - 89 * 86_400_000));
  const since7 = new Date(now.getTime() - 7 * 86_400_000).toISOString();

  const [
    { data: org }, { data: ideas }, { data: tests }, { data: shortlists }, { data: approvals }, { data: events },
    { data: reviewer }, { data: byProduct }, { data: brand }, { data: claims },
    { data: f1 }, { data: f2 }, { data: f3 }, { data: f4 }, { data: f5 },
  ] = await Promise.all([
    supabase.from("organizations").select("id, name").eq("id", orgId).maybeSingle(),
    supabase.from("creative_hypotheses").select("id, product_id, title, guard_status, created_at, products(name)").eq("org_id", orgId).order("created_at", { ascending: false }).limit(200),
    supabase.from("experiments").select("id, code, status, hypothesis_id, start_date, days, created_at, creative_hypotheses(title)").eq("org_id", orgId).order("created_at", { ascending: false }).limit(100),
    supabase.from("creator_shortlists").select("id, hypothesis_id, product_id").eq("org_id", orgId).order("created_at", { ascending: false }).limit(200),
    supabase.from("creator_outreach_approvals").select("creator_id, product_id, brand_creators(handle), products(name)").eq("org_id", orgId).limit(1000),
    supabase.from("creator_pipeline_events").select("creator_id, product_id, stage, created_at, brand_creators(handle), products(name)").eq("org_id", orgId).order("seq", { ascending: false }).limit(2000),
    supabase.from("org_reviewers").select("active").eq("org_id", orgId).eq("user_id", auth.user?.id ?? "").maybeSingle(),
    supabase.rpc("economics_by_product", { p_org: orgId, p_from: since90, p_to: today }),
    supabase.from("brand_profiles").select("shop_fee_pct").eq("org_id", orgId).maybeSingle(),
    supabase.from("product_claims").select("product_id, products(name)").eq("org_id", orgId).eq("status", "unverified").limit(1000),
    supabase.from("hypothesis_runs").select("product_id, error, created_at").eq("org_id", orgId).in("status", ["failed", "blocked"]).gte("created_at", since7),
    supabase.from("experiment_uploads").select("experiment_id, error, created_at").eq("org_id", orgId).eq("status", "failed").gte("created_at", since7),
    supabase.from("commerce_uploads").select("kind, error, created_at").eq("org_id", orgId).eq("status", "failed").gte("created_at", since7),
    supabase.from("creator_shortlists").select("id, error, created_at").eq("org_id", orgId).eq("status", "failed").gte("created_at", since7),
    supabase.from("content_collections").select("name, error, created_at").eq("org_id", orgId).in("status", ["failed", "blocked"]).gte("created_at", since7),
  ]);
  if (!org) notFound();

  const ideaIds = (ideas ?? []).map((i) => i.id as string);
  const testIds = (tests ?? []).map((t) => t.id as string);
  const [{ data: decisions }, { data: readouts }, { data: outcomes }, { data: uploads }, { data: queue }] = await Promise.all([
    ideaIds.length ? supabase.from("hypothesis_decisions").select("hypothesis_id, decision").in("hypothesis_id", ideaIds).order("seq", { ascending: false }) : Promise.resolve({ data: [] }),
    testIds.length ? supabase.from("experiment_readouts").select("id, experiment_id, verdict").in("experiment_id", testIds).order("created_at", { ascending: false }) : Promise.resolve({ data: [] }),
    testIds.length ? supabase.from("experiment_outcomes").select("readout_id").in("experiment_id", testIds) : Promise.resolve({ data: [] }),
    testIds.length ? supabase.from("experiment_uploads").select("experiment_id").in("experiment_id", testIds) : Promise.resolve({ data: [] }),
    reviewer?.active ? supabase.rpc("review_queue", { p_org: orgId, p_done: false, p_limit: 200 }) : Promise.resolve({ data: null }),
  ]);

  const latestDecision = new Map<string, "approve" | "reject">();
  for (const d of (decisions ?? []) as { hypothesis_id: string; decision: "approve" | "reject" }[]) if (!latestDecision.has(d.hypothesis_id)) latestDecision.set(d.hypothesis_id, d.decision);
  const testedIdeas = new Set((tests ?? []).map((t) => t.hypothesis_id as string));
  const shortlistedIdeas = new Set((shortlists ?? []).map((s) => s.hypothesis_id as string));
  const latestReadout = new Map<string, { id: string; verdict: string }>();
  for (const r of (readouts ?? []) as { id: string; experiment_id: string; verdict: string }[]) if (!latestReadout.has(r.experiment_id)) latestReadout.set(r.experiment_id, r);
  const decided = new Set(((outcomes ?? []) as { readout_id: string }[]).map((o) => o.readout_id));
  const uploadCount = new Map<string, number>();
  for (const u of (uploads ?? []) as { experiment_id: string }[]) uploadCount.set(u.experiment_id, (uploadCount.get(u.experiment_id) ?? 0) + 1);

  type Rel = { handle?: string; name?: string } | null;
  const one = (x: unknown) => (Array.isArray(x) ? x[0] : x) as Rel;
  const shortlistFor = new Map<string, string>();
  for (const s of (shortlists ?? []) as { id: string; product_id: string }[]) if (!shortlistFor.has(s.product_id)) shortlistFor.set(s.product_id, s.id);
  const creatorMap = new Map<string, Facts["creators"][number]>();
  for (const e of (events ?? []) as { creator_id: string; product_id: string; stage: string; created_at: string; brand_creators: unknown; products: unknown }[]) {
    const k = `${e.creator_id}|${e.product_id}`;
    if (!creatorMap.has(k))
      creatorMap.set(k, { creator_id: e.creator_id, product_id: e.product_id, handle: one(e.brand_creators)?.handle ?? "?", product: one(e.products)?.name ?? "", stage: e.stage, stage_at: e.created_at, hasApproval: false, shortlist_id: shortlistFor.get(e.product_id) ?? null });
  }
  for (const a of (approvals ?? []) as { creator_id: string; product_id: string; brand_creators: unknown; products: unknown }[]) {
    const k = `${a.creator_id}|${a.product_id}`;
    const c = creatorMap.get(k) ?? { creator_id: a.creator_id, product_id: a.product_id, handle: one(a.brand_creators)?.handle ?? "?", product: one(a.products)?.name ?? "", stage: null, stage_at: null, hasApproval: false, shortlist_id: shortlistFor.get(a.product_id) ?? null };
    c.hasApproval = true;
    creatorMap.set(k, c);
  }

  type BP = { product_id: string | null; product_name: string; units: number; unit_cost_cents: number | null };
  const sales = (byProduct ?? []) as BP[];
  const unverified = new Map<string, { product_id: string; product: string; count: number }>();
  for (const c of (claims ?? []) as { product_id: string; products: unknown }[]) {
    const u = unverified.get(c.product_id) ?? { product_id: c.product_id, product: one(c.products)?.name ?? "a product", count: 0 };
    u.count += 1;
    unverified.set(c.product_id, u);
  }

  const failures: Facts["failures"] = [
    ...(f1 ?? []).map((x) => ({ what: "Writing creative ideas", error: x.error, href: `/app/${orgId}/products/${x.product_id}#ideas`, at: x.created_at })),
    ...(f2 ?? []).map((x) => ({ what: "A test results upload", error: x.error, href: `/app/${orgId}/tests/${x.experiment_id}#result`, at: x.created_at })),
    ...(f3 ?? []).map((x) => ({ what: x.kind === "shop_orders" ? "An orders upload" : "An ads spend upload", error: x.error, href: `/app/${orgId}/economics`, at: x.created_at })),
    ...(f4 ?? []).map((x) => ({ what: "Finding creators", error: x.error, href: `/app/${orgId}/creators/${x.id}`, at: x.created_at })),
    ...(f5 ?? []).map((x) => ({ what: `The collection “${x.name}”`, error: x.error, href: `/app/${orgId}/library`, at: x.created_at })),
  ];

  const feed = buildFeed({
    orgId, today,
    ideas: (ideas ?? []).map((i) => ({
      id: i.id, product_id: i.product_id, product: one(i.products)?.name ?? "", title: i.title, guard: i.guard_status, created_at: i.created_at,
      decision: latestDecision.get(i.id) ?? null, hasTest: testedIdeas.has(i.id), hasShortlist: shortlistedIdeas.has(i.id),
    })),
    tests: (tests ?? []).map((t) => {
      const r = latestReadout.get(t.id);
      return {
        id: t.id, code: t.code, title: (one(t.creative_hypotheses) as { title?: string } | null)?.title ?? "", status: t.status, start_date: t.start_date, days: t.days,
        uploads: uploadCount.get(t.id) ?? 0, latestVerdict: r?.verdict ?? null, latestReadoutId: r?.id ?? null, decidedReadoutIds: r && decided.has(r.id) ? [r.id] : [], created_at: t.created_at,
      };
    }),
    creators: [...creatorMap.values()],
    reviewQueue: reviewer?.active ? ((queue ?? []) as unknown[]).length : null,
    missingCostProducts: sales.filter((s) => s.product_id && s.unit_cost_cents === null && s.units > 0).map((s) => ({ id: s.product_id as string, name: s.product_name, units: s.units })),
    unmatchedSalesNames: sales.filter((s) => !s.product_id).length,
    feeMissingWithOrders: sales.length > 0 && (brand?.shop_fee_pct === null || brand?.shop_fee_pct === undefined),
    unverifiedClaims: [...unverified.values()],
    failures,
  });

  const groups = (Object.keys(GROUPS) as FeedItem["group"][]).map((g) => ({ g, items: feed.filter((i) => i.group === g) })).filter((x) => x.items.length);

  return (
    <>
      <BrandTabs orgId={orgId} orgName={org.name} active="today" />
      <h1 className="mt-6 text-3xl font-semibold tracking-tight">Today</h1>
      <p className="mt-2 max-w-2xl text-sm opacity-70">
        Everything waiting for you across ideas, tests, creators and money, most urgent first. Nothing goes live until you say yes.
      </p>
      {feed.length === 0 ? (
        <div className="mt-8 rounded-xl border border-current/15 p-5 text-sm">
          <p className="font-medium">You&apos;re all caught up.</p>
          <p className="mt-1 opacity-70">
            Next good moves: add products, collect videos in the <Link href={`/app/${orgId}/library`} className="underline">Content library</Link>,
            then ask for creative ideas on a product page.
          </p>
        </div>
      ) : (
        groups.map(({ g, items }) => (
          <section key={g} className="mt-8">
            <h2 className="text-sm font-medium uppercase tracking-[0.15em] opacity-60">{GROUPS[g]} ({items.length})</h2>
            <ul className="mt-2 divide-y divide-current/10 rounded-xl border border-current/15 text-sm">
              {items.map((i) => (
                <li key={i.key} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                  <span className="min-w-0 flex-1">
                    <span className="font-medium">{i.priority === 1 ? "● " : ""}{i.title}</span>
                    {i.detail && <span className="block text-xs opacity-60">{i.detail}</span>}
                  </span>
                  <Link href={i.href} className="shrink-0 rounded-lg border border-current/30 px-3 py-1.5 font-medium hover:bg-current/5">{i.cta}</Link>
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
    </>
  );
}

export default function TodayPage(props: PageProps<"/app/[orgId]/today">) {
  return (
    <main className="mx-auto w-full max-w-4xl flex-1 px-6 py-16">
      <Suspense fallback={<p className="opacity-70">Loading today…</p>}>
        <Today params={props.params} />
      </Suspense>
    </main>
  );
}
