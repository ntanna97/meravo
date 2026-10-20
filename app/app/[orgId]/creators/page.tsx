import { EmptyState } from "@/components/empty-state";
import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { BrandTabs } from "@/components/brand-tabs";
import { STAGES, type Stage } from "@/lib/creators/match";

export const metadata = { title: "Creators · Meravo" };

async function Creators({ params }: { params: Promise<{ orgId: string }> }) {
  const { orgId } = await params;
  const supabase = await createClient();
  const [
    { data: org, error: orgError },
    { data: lists, error: listsError },
    { data: events, error: eventsError },
  ] = await Promise.all([
    supabase
      .from("organizations")
      .select("id, name")
      .eq("id", orgId)
      .maybeSingle(),
    supabase
      .from("creator_shortlists")
      .select(
        "id, status, matched, created_at, products(name), creative_hypotheses(title)",
      )
      .eq("org_id", orgId)
      .order("created_at", { ascending: false })
      .limit(50),
    supabase
      .from("creator_pipeline_events")
      .select(
        "creator_id, product_id, stage, created_at, brand_creators(handle), products(name)",
      )
      .eq("org_id", orgId)
      .order("seq", { ascending: false })
      .limit(1000),
  ]);
  if ([orgError, listsError, eventsError].some(Boolean))
    throw new Error("Could not load this workspace view");
  if (!org) notFound();

  type Ev = {
    creator_id: string;
    product_id: string;
    stage: Stage;
    created_at: string;
    brand_creators: { handle: string } | null;
    products: { name: string } | null;
  };
  const current = new Map<string, Ev>();
  for (const e of (events ?? []) as unknown as Ev[]) {
    const k = `${e.creator_id}|${e.product_id}`;
    if (!current.has(k)) current.set(k, e);
  }
  const counts = new Map<Stage, number>();
  for (const e of current.values())
    counts.set(e.stage, (counts.get(e.stage) ?? 0) + 1);
  type L = {
    id: string;
    status: string;
    matched: number;
    created_at: string;
    products: { name: string } | null;
    creative_hypotheses: { title: string } | null;
  };

  return (
    <>
      <BrandTabs orgId={orgId} orgName={org.name} active="creators" />
      <h1 className="mt-6 text-3xl font-semibold tracking-tight">Creators</h1>
      <p className="mt-2 max-w-2xl text-sm opacity-70">
        Find creators for an approved creative idea (on a product page, click{" "}
        <span className="font-medium">Find creators</span>), approve your
        message, contact them yourself, and track each one here. Meravo never
        sends anything.
      </p>

      <section className="mt-8">
        <h2 className="text-sm font-medium uppercase tracking-[0.15em] opacity-60">
          Pipeline
        </h2>
        <div className="mt-2 flex flex-wrap gap-2 text-sm">
          {(Object.keys(STAGES) as Stage[])
            .filter((s) => s !== "found")
            .map((s) => (
              <span
                key={s}
                className="rounded-lg border border-current/15 px-3 py-2"
              >
                {STAGES[s]}:{" "}
                <span className="font-semibold">{counts.get(s) ?? 0}</span>
              </span>
            ))}
        </div>
        {current.size > 0 && (
          <ul className="mt-3 divide-y divide-current/10 rounded-xl border border-current/15 text-sm">
            {[...current.values()].slice(0, 100).map((e) => (
              <li
                key={`${e.creator_id}|${e.product_id}`}
                className="flex flex-wrap justify-between gap-2 px-4 py-2"
              >
                <span>
                  @{e.brand_creators?.handle} · {e.products?.name}
                </span>
                <span className="opacity-70">
                  {STAGES[e.stage]} ·{" "}
                  {new Date(e.created_at).toLocaleDateString("en-US", {
                    month: "short",
                    day: "numeric",
                  })}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="mt-8">
        <h2 className="text-sm font-medium uppercase tracking-[0.15em] opacity-60">
          Shortlists
        </h2>
        {(lists ?? []).length === 0 ? (
          <EmptyState
            icon="creators"
            title="Find the right voice for your product."
            description="Collect creative signals in your library, then approve a product idea to match creators with a relevant creative direction."
            href={`/app/${orgId}/products`}
            action="Explore product ideas"
          />
        ) : (
          <ul className="mt-2 divide-y divide-current/10 rounded-xl border border-current/15 text-sm">
            {((lists ?? []) as unknown as L[]).map((l) => (
              <li key={l.id}>
                <Link
                  href={`/app/${orgId}/creators/${l.id}`}
                  className="flex flex-wrap justify-between gap-2 px-4 py-3 hover:bg-current/5"
                >
                  <span>
                    {l.creative_hypotheses?.title ?? "Idea"}{" "}
                    <span className="opacity-60">· {l.products?.name}</span>
                  </span>
                  <span className="opacity-70">
                    {l.status === "completed"
                      ? `${l.matched} creators`
                      : l.status}{" "}
                    ·{" "}
                    {new Date(l.created_at).toLocaleDateString("en-US", {
                      month: "short",
                      day: "numeric",
                    })}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

export default function CreatorsPage(
  props: PageProps<"/app/[orgId]/creators">,
) {
  return (
    <main id="workspace-content" tabIndex={-1} className="workspace-page">
      <Suspense fallback={<p className="opacity-70">Loading creators…</p>}>
        <Creators params={props.params} />
      </Suspense>
    </main>
  );
}
