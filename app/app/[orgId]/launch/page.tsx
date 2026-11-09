import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { BrandTabs, ScoreBadge } from "@/components/brand-tabs";
import { EmptyState } from "@/components/empty-state";
import { Status, type Tone } from "@/components/status";
import { productScore } from "@/lib/completeness";

export const metadata = { title: "Launch kit · Meravo" };

const STATUS: Record<string, string> = {
  none: "Not started",
  pending: "Writing…",
  running: "Writing…",
  completed: "Draft ready",
  failed: "Didn't finish",
  blocked: "Paused (AI budget)",
};

const TONE: Record<string, Tone> = {
  Approved: "good",
  "Draft ready": "info",
  "Didn't finish": "urgent",
  "Paused (AI budget)": "warn",
};

async function LaunchList({ params }: { params: Promise<{ orgId: string }> }) {
  const { orgId } = await params;
  const supabase = await createClient();
  const [{ data: org }, { data: products }, { data: drafts }, { data: approvals }] = await Promise.all([
    supabase.from("organizations").select("id, name").eq("id", orgId).maybeSingle(),
    supabase.from("products").select("id, name, category, price_cents, size, ingredients, description, product_claims(status)").eq("org_id", orgId).order("created_at", { ascending: false }),
    supabase.from("listing_drafts").select("id, product_id, status, guard_status, created_at").eq("org_id", orgId).order("created_at", { ascending: false }),
    supabase.from("listing_approvals").select("draft_id").eq("org_id", orgId),
  ]);
  if (!org) notFound();
  const latest = new Map<string, { id: string; status: string; guard_status: string | null }>();
  for (const d of drafts ?? []) if (!latest.has(d.product_id)) latest.set(d.product_id, d);
  const approved = new Set((approvals ?? []).map((a) => a.draft_id as string));
  const latestDrafts = [...latest.values()];
  const approvedCount = latestDrafts.filter((d) => approved.has(d.id)).length;
  const readyCount = latestDrafts.filter((d) => !approved.has(d.id) && d.status === "completed" && d.guard_status !== "blocked").length;

  return (
    <>
      <BrandTabs orgId={orgId} orgName={org.name} active="launch" />
      <h1 className="mt-6 text-3xl font-semibold tracking-tight">Launch kit</h1>
      <p className="page-summary">
        {(products ?? []).length === 0 ? (
          "TikTok Shop listings written from your verified claims, ready to paste into Seller Center"
        ) : (
          <>
            <strong>{approvedCount} of {(products ?? []).length}</strong> products have an approved listing
            {readyCount ? ` · ${readyCount} ${readyCount === 1 ? "draft" : "drafts"} waiting for you` : ""}
          </>
        )}
      </p>
      {(products ?? []).length === 0 ? (
        <EmptyState
          icon="launch"
          title="Add a product to launch."
          description="Import your catalog from Shopify or Amazon, or add one product by hand. The launch kit works from its facts and verified claims."
          href={`/app/${orgId}/products/import`}
          action="Import products"
        />
      ) : (
        <ul className="mt-8 divide-y divide-current/10 rounded-xl border border-current/15">
          {(products ?? []).map((p) => {
            const claims = p.product_claims ?? [];
            const verified = claims.filter((c) => c.status === "verified").length;
            const d = latest.get(p.id);
            const state = d ? (approved.has(d.id) ? "Approved" : STATUS[d.status] ?? d.status) : STATUS.none;
            return (
              <li key={p.id}>
                <Link href={`/app/${orgId}/launch/${p.id}`} className="flex flex-wrap items-center justify-between gap-4 px-5 py-4 hover:bg-current/5">
                  <span>
                    <span className="font-medium">{p.name}</span>
                    {p.category && <span className="ml-2 text-sm opacity-60">{p.category}</span>}
                    <span className="mt-1 block"><ScoreBadge percent={productScore({ ...p, verified_claims: verified }).percent} /></span>
                  </span>
                  <span className="text-right text-sm">
                    <Status tone={TONE[state] ?? "neutral"}>{state}</Status>
                    {d?.guard_status === "blocked" && <span className="block text-xs text-red-700">Safety check blocked this draft</span>}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

export default function LaunchPage(props: PageProps<"/app/[orgId]/launch">) {
  return (
    <main id="workspace-content" tabIndex={-1} className="workspace-page">
      <Suspense fallback={<p className="opacity-70">Loading launch kit…</p>}>
        <LaunchList params={props.params} />
      </Suspense>
    </main>
  );
}
