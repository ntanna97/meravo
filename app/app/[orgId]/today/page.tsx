import { Figures } from "@/components/figures";
import { Status } from "@/components/status";
import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { Icon } from "@/components/identity";
import { BrandTabs } from "@/components/brand-tabs";
import { availableProviders } from "@/lib/tiktok/config";
import { buildFeed, type Facts, type FeedItem } from "@/lib/today";
import { weekOf } from "@/lib/briefs/briefs";
import { skillHeadlines } from "@/lib/skills/headline";
import { loadAccount } from "@/lib/agency/load";
import { weeklyLoop } from "@/lib/loop";
import { WeeklyLoop } from "@/components/weekly-loop";

export const metadata = { title: "Today · Meravo" };

const GROUPS: Record<FeedItem["group"], string> = {
  decide: "Needs your decision",
  fix: "Something didn't finish",
  do: "To do this week",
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
    { data: org, error: orgError },
    { data: ideas, error: ideasError },
    { data: tests, error: testsError },
    { data: shortlists, error: shortlistsError },
    { data: approvals, error: approvalsError },
    { data: events, error: eventsError },
    { data: reviewer, error: reviewerError },
    { data: byProduct, error: byProductError },
    { data: brand, error: brandError },
    { data: claims, error: claimsError },
    { data: f1, error: f1Error },
    { data: f2, error: f2Error },
    { data: f3, error: f3Error },
    { data: f4, error: f4Error },
    { data: f5, error: f5Error },
    { data: tiktok, error: tiktokError },
    { data: connectionOwner, error: ownerError },
  ] = await Promise.all([
    supabase
      .from("organizations")
      .select("id, name")
      .eq("id", orgId)
      .maybeSingle(),
    supabase
      .from("creative_hypotheses")
      .select("id, product_id, title, guard_status, created_at, source, sell_multiplier, products(name)")
      .eq("org_id", orgId)
      .order("created_at", { ascending: false })
      .limit(200),
    supabase
      .from("experiments")
      .select(
        "id, code, status, hypothesis_id, start_date, days, created_at, creative_hypotheses(title)",
      )
      .eq("org_id", orgId)
      .order("created_at", { ascending: false })
      .limit(100),
    supabase
      .from("creator_shortlists")
      .select("id, hypothesis_id, product_id")
      .eq("org_id", orgId)
      .order("created_at", { ascending: false })
      .limit(200),
    supabase
      .from("creator_outreach_approvals")
      .select("creator_id, product_id, brand_creators(handle), products(name)")
      .eq("org_id", orgId)
      .limit(1000),
    supabase
      .from("creator_pipeline_events")
      .select(
        "creator_id, product_id, stage, created_at, brand_creators(handle), products(name)",
      )
      .eq("org_id", orgId)
      .order("seq", { ascending: false })
      .limit(2000),
    supabase
      .from("org_reviewers")
      .select("active")
      .eq("org_id", orgId)
      .eq("user_id", auth.user?.id ?? "")
      .maybeSingle(),
    supabase.rpc("economics_by_product", {
      p_org: orgId,
      p_from: since90,
      p_to: today,
    }),
    supabase
      .from("brand_profiles")
      .select("shop_fee_pct, positioning, target_audience, tone_of_voice")
      .eq("org_id", orgId)
      .maybeSingle(),
    supabase
      .from("product_claims")
      .select("product_id, products(name)")
      .eq("org_id", orgId)
      .eq("status", "unverified")
      .limit(1000),
    supabase
      .from("hypothesis_runs")
      .select("product_id, error, created_at")
      .eq("org_id", orgId)
      .in("status", ["failed", "blocked"])
      .gte("created_at", since7),
    supabase
      .from("experiment_uploads")
      .select("experiment_id, error, created_at")
      .eq("org_id", orgId)
      .eq("status", "failed")
      .gte("created_at", since7),
    supabase
      .from("commerce_uploads")
      .select("kind, error, created_at")
      .eq("org_id", orgId)
      .eq("status", "failed")
      .gte("created_at", since7),
    supabase
      .from("creator_shortlists")
      .select("id, error, created_at")
      .eq("org_id", orgId)
      .eq("status", "failed")
      .gte("created_at", since7),
    supabase
      .from("content_collections")
      .select("name, error, created_at")
      .eq("org_id", orgId)
      .in("status", ["failed", "blocked"])
      .gte("created_at", since7),
    supabase.from("tiktok_connections").select("status").eq("org_id", orgId),
    supabase
      .from("memberships")
      .select("role")
      .eq("org_id", orgId)
      .eq("user_id", auth.user?.id ?? "")
      .maybeSingle(),
  ]);
  if (
    [
      orgError,
      ideasError,
      testsError,
      shortlistsError,
      approvalsError,
      eventsError,
      reviewerError,
      byProductError,
      brandError,
      claimsError,
      f1Error,
      f2Error,
      f3Error,
      f4Error,
      f5Error,
      tiktokError,
      ownerError,
    ].some(Boolean)
  )
    throw new Error("Could not load your priorities");
  if (!org) notFound();

  const [
    { count: productCount, error: productError },
    { count: collectionCount, error: collectionError },
  ] = await Promise.all([
    supabase
      .from("products")
      .select("id", { count: "exact", head: true })
      .eq("org_id", orgId),
    supabase
      .from("content_collections")
      .select("id", { count: "exact", head: true })
      .eq("org_id", orgId),
  ]);
  if (productError || collectionError)
    throw new Error("Could not load workspace progress");

  const ideaIds = (ideas ?? []).map((i) => i.id as string);
  const testIds = (tests ?? []).map((t) => t.id as string);
  const [
    { data: decisions, error: decisionsError },
    { data: readouts, error: readoutsError },
    { data: outcomes, error: outcomesError },
    { data: uploads, error: uploadsError },
    { data: queue, error: queueError },
  ] = await Promise.all([
    ideaIds.length
      ? supabase
          .from("hypothesis_decisions")
          .select("hypothesis_id, decision")
          .in("hypothesis_id", ideaIds)
          .order("seq", { ascending: false })
      : Promise.resolve({ data: [], error: null }),
    testIds.length
      ? supabase
          .from("experiment_readouts")
          .select("id, experiment_id, verdict")
          .in("experiment_id", testIds)
          .order("created_at", { ascending: false })
      : Promise.resolve({ data: [], error: null }),
    testIds.length
      ? supabase
          .from("experiment_outcomes")
          .select("readout_id")
          .in("experiment_id", testIds)
      : Promise.resolve({ data: [], error: null }),
    testIds.length
      ? supabase
          .from("experiment_uploads")
          .select("experiment_id")
          .in("experiment_id", testIds)
      : Promise.resolve({ data: [], error: null }),
    reviewer?.active
      ? supabase.rpc("review_queue", {
          p_org: orgId,
          p_done: false,
          p_limit: 200,
        })
      : Promise.resolve({ data: null, error: null }),
  ]);

  if (
    [
      decisionsError,
      readoutsError,
      outcomesError,
      uploadsError,
      queueError,
    ].some(Boolean)
  )
    throw new Error("Could not load your action queue");

  const latestDecision = new Map<string, "approve" | "reject">();
  for (const d of (decisions ?? []) as {
    hypothesis_id: string;
    decision: "approve" | "reject";
  }[])
    if (!latestDecision.has(d.hypothesis_id))
      latestDecision.set(d.hypothesis_id, d.decision);
  const testedIdeas = new Set(
    (tests ?? []).map((t) => t.hypothesis_id as string),
  );
  const shortlistedIdeas = new Set(
    (shortlists ?? []).map((s) => s.hypothesis_id as string),
  );
  const latestReadout = new Map<string, { id: string; verdict: string }>();
  for (const r of (readouts ?? []) as {
    id: string;
    experiment_id: string;
    verdict: string;
  }[])
    if (!latestReadout.has(r.experiment_id))
      latestReadout.set(r.experiment_id, r);
  const decided = new Set(
    ((outcomes ?? []) as { readout_id: string }[]).map((o) => o.readout_id),
  );
  const uploadCount = new Map<string, number>();
  for (const u of (uploads ?? []) as { experiment_id: string }[])
    uploadCount.set(
      u.experiment_id,
      (uploadCount.get(u.experiment_id) ?? 0) + 1,
    );

  type Rel = { handle?: string; name?: string } | null;
  const one = (x: unknown) => (Array.isArray(x) ? x[0] : x) as Rel;
  const shortlistFor = new Map<string, string>();
  for (const s of (shortlists ?? []) as { id: string; product_id: string }[])
    if (!shortlistFor.has(s.product_id)) shortlistFor.set(s.product_id, s.id);
  const creatorMap = new Map<string, Facts["creators"][number]>();
  for (const e of (events ?? []) as {
    creator_id: string;
    product_id: string;
    stage: string;
    created_at: string;
    brand_creators: unknown;
    products: unknown;
  }[]) {
    const k = `${e.creator_id}|${e.product_id}`;
    if (!creatorMap.has(k))
      creatorMap.set(k, {
        creator_id: e.creator_id,
        product_id: e.product_id,
        handle: one(e.brand_creators)?.handle ?? "?",
        product: one(e.products)?.name ?? "",
        stage: e.stage,
        stage_at: e.created_at,
        hasApproval: false,
        shortlist_id: shortlistFor.get(e.product_id) ?? null,
      });
  }
  for (const a of (approvals ?? []) as {
    creator_id: string;
    product_id: string;
    brand_creators: unknown;
    products: unknown;
  }[]) {
    const k = `${a.creator_id}|${a.product_id}`;
    const c = creatorMap.get(k) ?? {
      creator_id: a.creator_id,
      product_id: a.product_id,
      handle: one(a.brand_creators)?.handle ?? "?",
      product: one(a.products)?.name ?? "",
      stage: null,
      stage_at: null,
      hasApproval: false,
      shortlist_id: shortlistFor.get(a.product_id) ?? null,
    };
    c.hasApproval = true;
    creatorMap.set(k, c);
  }

  type BP = {
    product_id: string | null;
    product_name: string;
    units: number;
    unit_cost_cents: number | null;
  };
  const sales = (byProduct ?? []) as BP[];
  const unverified = new Map<
    string,
    { product_id: string; product: string; count: number }
  >();
  for (const c of (claims ?? []) as {
    product_id: string;
    products: unknown;
  }[]) {
    const u = unverified.get(c.product_id) ?? {
      product_id: c.product_id,
      product: one(c.products)?.name ?? "a product",
      count: 0,
    };
    u.count += 1;
    unverified.set(c.product_id, u);
  }

  const failures: Facts["failures"] = [
    ...(f1 ?? []).map((x) => ({
      what: "Writing creative ideas",
      error: x.error,
      href: `/app/${orgId}/products/${x.product_id}#ideas`,
      at: x.created_at,
    })),
    ...(f2 ?? []).map((x) => ({
      what: "A test results upload",
      error: x.error,
      href: `/app/${orgId}/tests/${x.experiment_id}#result`,
      at: x.created_at,
    })),
    ...(f3 ?? []).map((x) => ({
      what:
        x.kind === "shop_orders" ? "An orders upload" : "An ads spend upload",
      error: x.error,
      href: `/app/${orgId}/economics`,
      at: x.created_at,
    })),
    ...(f4 ?? []).map((x) => ({
      what: "Finding creators",
      error: x.error,
      href: `/app/${orgId}/creators/${x.id}`,
      at: x.created_at,
    })),
    ...(f5 ?? []).map((x) => ({
      what: `The collection “${x.name}”`,
      error: x.error,
      href: `/app/${orgId}/library`,
      at: x.created_at,
    })),
  ];

  const [{ data: listingDrafts }, { data: listingApprovals }] =
    await Promise.all([
      supabase
        .from("listing_drafts")
        .select(
          "id, product_id, status, guard_status, created_at, products(name)",
        )
        .eq("org_id", orgId)
        .order("created_at", { ascending: false })
        .limit(200),
      supabase.from("listing_approvals").select("draft_id").eq("org_id", orgId),
    ]);
  const approvedDrafts = new Set(
    (listingApprovals ?? []).map((a) => a.draft_id as string),
  );
  const latestListing = new Map<
    string,
    NonNullable<Facts["listings"]>[number]
  >();
  for (const d of listingDrafts ?? []) {
    if (latestListing.has(d.product_id)) continue;
    const prod = (Array.isArray(d.products) ? d.products[0] : d.products) as {
      name?: string;
    } | null;
    latestListing.set(d.product_id, {
      draft_id: d.id,
      product_id: d.product_id,
      product: prod?.name ?? "a product",
      status: d.status,
      guard: d.guard_status,
      approved: approvedDrafts.has(d.id),
      created_at: d.created_at,
    });
  }

  // Posted-video checks: newest check per creator × product.
  const [{ data: postRows }, { data: checkRows }] = await Promise.all([
    supabase.from("creator_posts").select("id, creator_id, product_id").eq("org_id", orgId).limit(1000),
    supabase.from("post_checks").select("post_id, status, verdict, created_at").eq("org_id", orgId).order("created_at", { ascending: false }).limit(1000),
  ]);
  const postOf = new Map((postRows ?? []).map((p) => [p.id as string, `${p.creator_id}|${p.product_id}`]));
  for (const p of postRows ?? []) {
    const c = creatorMap.get(`${p.creator_id}|${p.product_id}`);
    if (c) c.hasPost = true;
  }
  for (const ch of checkRows ?? []) {
    const c = creatorMap.get(postOf.get(ch.post_id) ?? "");
    if (c && c.latestCheck === undefined) c.latestCheck = { status: ch.status, verdict: ch.verdict, at: ch.created_at };
  }

  const [{ data: weeklyRuns }, { data: videoUploads }] = await Promise.all([
    supabase.from("hypothesis_runs").select("id").eq("org_id", orgId).eq("kind", "weekly_brief").eq("week_of", weekOf(new Date())).limit(1),
    supabase.from("commerce_uploads").select("created_at").eq("org_id", orgId).eq("kind", "shop_videos").eq("status", "completed").order("created_at", { ascending: false }).limit(1),
  ]);

  const { data: orgRow } = await supabase.from("organizations").select("id, name, is_demo").eq("id", orgId).maybeSingle();
  const skillFindings = orgRow && !orgRow.is_demo ? await skillHeadlines(supabase, orgRow) : [];

  // Running the ad accounts: only once the client's own spend is in (a tracker-only brand never sees these).
  let agency: Parameters<typeof buildFeed>[0]["agency"];
  if (orgRow && !orgRow.is_demo) {
    try {
      const acct = await loadAccount(supabase, orgRow);
      if (acct.ready && (acct.real.has("channel_daily") || acct.sets.length || acct.planRows.length)) agency = {
        owner: connectionOwner?.role === "owner",
        toApprove: acct.sets.filter((x) => x.state === "to_approve").map((x) => ({ id: x.id, title: x.title, n: x.items.length })),
        toApply: acct.sets.filter((x) => x.state === "to_apply").map((x) => ({ id: x.id, title: x.title })),
        notMatching: acct.sets.filter((x) => x.checks?.some((c) => c.state === "not_matching")).map((x) => ({ id: x.id, title: x.title })),
        planMissing: !acct.plan, planDraft: Boolean(acct.draft),
      };
    } catch { /* Today never fails because of the agency pages. */ }
  }

  const feed = buildFeed({
    skillFindings,
    agency,
    tiktok: {
      canManage: connectionOwner?.role === "owner",
      available:
        availableProviders().length === 3 &&
        Boolean(process.env.TRIGGER_SECRET_KEY),
      missing:
        4 - (tiktok ?? []).filter((r) => r.status === "connected").length,
      needsAttention: (tiktok ?? []).some(
        (r) => r.status === "needs_attention",
      ),
    },
    listings: [...latestListing.values()],
    referenceBriefs: await (async () => {
      const { data: rb } = await supabase.from("reference_briefs").select("id, title, created_at, guard_status").eq("org_id", orgId)
        .eq("status", "completed").neq("guard_status", "blocked").order("created_at", { ascending: false }).limit(10);
      const ids = (rb ?? []).map((r) => r.id as string);
      const { data: dec } = ids.length ? await supabase.from("reference_brief_decisions").select("brief_id").in("brief_id", ids) : { data: [] };
      const decided = new Set((dec ?? []).map((d) => d.brief_id as string));
      return (rb ?? []).filter((r) => !decided.has(r.id as string)).map((r) => ({ id: r.id as string, title: r.title as string | null, created_at: r.created_at as string }));
    })(),
    weekly: {
      hasProducts: (productCount ?? 0) > 0,
      briefsThisWeek: (weeklyRuns ?? []).length > 0,
      lastVideoUpload: videoUploads?.[0]?.created_at ?? null,
    },
    orgId,
    today,
    ideas: (ideas ?? []).map((i) => ({
      id: i.id,
      product_id: i.product_id,
      product: one(i.products)?.name ?? "",
      title: i.title,
      guard: i.guard_status,
      created_at: i.created_at,
      decision: latestDecision.get(i.id) ?? null,
      hasTest: testedIdeas.has(i.id),
      hasShortlist: shortlistedIdeas.has(i.id),
      source: i.source,
      sell: i.sell_multiplier === null || i.sell_multiplier === undefined ? null : Number(i.sell_multiplier),
    })),
    tests: (tests ?? []).map((t) => {
      const r = latestReadout.get(t.id);
      return {
        id: t.id,
        code: t.code,
        title:
          (one(t.creative_hypotheses) as { title?: string } | null)?.title ??
          "",
        status: t.status,
        start_date: t.start_date,
        days: t.days,
        uploads: uploadCount.get(t.id) ?? 0,
        latestVerdict: r?.verdict ?? null,
        latestReadoutId: r?.id ?? null,
        decidedReadoutIds: r && decided.has(r.id) ? [r.id] : [],
        created_at: t.created_at,
      };
    }),
    creators: [...creatorMap.values()],
    reviewQueue: reviewer?.active ? ((queue ?? []) as unknown[]).length : null,
    missingCostProducts: sales
      .filter((s) => s.product_id && s.unit_cost_cents === null && s.units > 0)
      .map((s) => ({
        id: s.product_id as string,
        name: s.product_name,
        units: s.units,
      })),
    unmatchedSalesNames: sales.filter((s) => !s.product_id).length,
    feeMissingWithOrders:
      sales.length > 0 &&
      (brand?.shop_fee_pct === null || brand?.shop_fee_pct === undefined),
    unverifiedClaims: [...unverified.values()],
    failures,
  });

  const steps = [
    {
      key: "brand",
      title: "Define your brand",
      detail: "Set the voice, audience and boundaries behind every idea.",
      done: Boolean(
        brand?.positioning && brand?.target_audience && brand?.tone_of_voice,
      ),
    },
    {
      key: "products",
      title: "Add your product knowledge",
      detail:
        "Import your catalog, then verify the claims you can stand behind.",
      done: (productCount ?? 0) > 0,
    },
    {
      key: "library",
      title: "Find your first creative signals",
      detail: "Collect relevant content to inform your next direction.",
      done: (collectionCount ?? 0) > 0,
    },
  ];
  const completedSteps = steps.filter((step) => step.done).length;
  // The weekly loop (brief → creators → sales → test): where each product is this week.
  const loop = weeklyLoop({
    orgId,
    today,
    ideas: (ideas ?? []).map((i) => ({
      id: i.id as string,
      product_id: i.product_id as string,
      product: one(i.products)?.name ?? "",
      created_at: i.created_at as string,
      decision: latestDecision.get(i.id as string) ?? null,
      guard: i.guard_status as string,
    })),
    creators: [...creatorMap.values()].map((c) => ({ product_id: c.product_id, product: c.product, stage: c.stage })),
    sales: sales.map((x) => ({ product_id: x.product_id, product_name: x.product_name, units: Number(x.units) })),
    tests: (tests ?? []).map((t) => ({
      id: t.id as string,
      code: t.code as string,
      hypothesis_id: (t.hypothesis_id as string | null) ?? null,
      status: t.status as string,
      latestVerdict: latestReadout.get(t.id as string)?.verdict ?? null,
    })),
  });
  const groups = (Object.keys(GROUPS) as FeedItem["group"][])
    .map((g) => ({ g, items: feed.filter((i) => i.group === g) }))
    .filter((x) => x.items.length);

  return (
    <>
      <BrandTabs orgId={orgId} orgName={org.name} active="today" />
      <AdminTestLink orgId={orgId} />
      <div className="today-heading">
        <div>
          <h1>Today</h1>
          <p className="page-summary">
            {feed.length === 0 ? (
              "Nothing is waiting on you right now."
            ) : (
              <>
                <strong>{feed.filter((i) => i.group === "decide").length} waiting for your decision</strong>, {feed.length} things to do in total.
              </>
            )}
          </p>
        </div>
        {feed[0] && (
          <Link href={feed[0].href} className="primary-button">
            {feed[0].cta}
          </Link>
        )}
      </div>
      <WeeklyLoop rows={loop} orgId={orgId} />
      <Figures
        className="mb-8"
        label="Workspace overview"
        items={[
          { label: "Awaiting a decision", value: feed.filter((i) => i.group === "decide").length },
          { label: "Tests running", value: (tests ?? []).filter((t) => t.status === "running").length },
          { label: "Creative ideas", value: ideas?.length ?? 0, hint: "Most recent 200" },
          { label: "Products", value: productCount ?? 0 },
        ]}
      />
      <div className={completedSteps < steps.length ? "today-columns" : ""}>
        <div>
          <div className="section-heading">
            <h2>To do</h2>
            <span className="count-pill">{feed.length} items</span>
          </div>
          {feed.length === 0 ? (
            <div className="queue-empty">
              <Icon name="check" />
              <h3>Nothing to do right now</h3>
              <p>
                Decisions, approvals and follow-ups land here as your products,
                briefs and tests move along.
              </p>
              <Link
                href={`/app/${orgId}/products`}
                className="secondary-button mt-5"
              >
                Explore your products <Icon name="arrow" />
              </Link>
            </div>
          ) : (
            groups.map(({ g, items }) => (
              <section key={g} className="mt-6 first:mt-0">
                <h2 className="text-sm font-semibold">
                  {GROUPS[g]} <span className="font-normal opacity-70">{items.length}</span>
                </h2>
                <ul className="mt-2 divide-y divide-current/10 rounded-xl border border-current/15 text-sm">
                  {items.map((i) => (
                    <li
                      key={i.key}
                      className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                    >
                      <span className="min-w-0 flex-1">
                        <span className="font-medium">
                          {i.title}
                          {i.priority === 1 && <Status tone="urgent" className="ml-2">Urgent</Status>}
                        </span>
                        {i.detail && (
                          <span className="block text-xs opacity-60">
                            {i.detail}
                          </span>
                        )}
                      </span>
                      <Link
                        href={i.href}
                        className="secondary-button shrink-0"
                      >
                        {i.cta}
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            ))
          )}
        </div>
        {completedSteps < steps.length && (
          <aside className="today-aside" aria-label="Brand setup">
            <section className="setup-panel">
              <div className="section-heading">
                <h2>Set up your brand</h2>
                <span className="count-pill">
                  {completedSteps} of {steps.length} done
                </span>
              </div>
              <p>Each step makes the briefs and scores more specific to you.</p>
              <ol className="setup-steps">
                {steps.map((step) => (
                  <li key={step.key}>
                    <Link href={`/app/${orgId}/${step.key}`}>
                      <span
                        className={`step-number ${step.done ? "step-done" : ""}`}
                        aria-label={step.done ? "Done" : "To do"}
                      >
                        {step.done && <Icon name="check" />}
                      </span>
                      <span>
                        <strong>{step.title}</strong>
                        <small>{step.detail}</small>
                      </span>
                      <Icon name="arrow" />
                    </Link>
                  </li>
                ))}
              </ol>
            </section>
          </aside>
        )}
      </div>
    </>
  );
}

export default function TodayPage(props: PageProps<"/app/[orgId]/today">) {
  return (
    <main id="workspace-content" tabIndex={-1} className="workspace-page">
      <Suspense fallback={<p className="opacity-70">Loading today…</p>}>
        <Today params={props.params} />
      </Suspense>
    </main>
  );
}

/** Platform admins only: a link to the test checklist (Step 51). Renders nothing for everyone else. */
async function AdminTestLink({ orgId }: { orgId: string }) {
  const supabase = await createClient();
  const { data: admin } = await supabase.rpc("is_platform_admin");
  if (!admin) return null;
  return <p className="mt-2 text-xs"><Link href={`/app/${orgId}/test-checklist`} className="underline">Admin: test checklist and test kit</Link></p>;
}
