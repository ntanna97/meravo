import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { BrandTabs } from "@/components/brand-tabs";
import { ActionForm } from "@/components/action-form";
import { CopyButton } from "@/components/copy-button";
import { buttonClass, inputClass, formatPrice } from "@/lib/ui";
import { listingToText, missingForListing, type Listing } from "@/lib/launch/listing";
import type { GuardFinding } from "@/lib/content/hypotheses";
import { AutoRefresh } from "../../products/import/[importId]/auto-refresh";
import { approveListing, requestListing } from "../actions";

export const metadata = { title: "Launch kit · Meravo" };

const when = (s: string) => new Date(s).toLocaleString("en-US", { timeZone: "America/New_York", dateStyle: "medium", timeStyle: "short" });

async function ProductLaunch({
  params, searchParams,
}: {
  params: Promise<{ orgId: string; productId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { orgId, productId } = await params;
  const sp = await searchParams;
  const supabase = await createClient();
  const [{ data: org }, { data: product }, { data: drafts }] = await Promise.all([
    supabase.from("organizations").select("id, name").eq("id", orgId).maybeSingle(),
    supabase.from("products").select("id, name, category, price_cents, currency, size, ingredients, description, product_claims(status)").eq("id", productId).eq("org_id", orgId).maybeSingle(),
    supabase.from("listing_drafts").select("*").eq("product_id", productId).order("created_at", { ascending: false }).limit(5),
  ]);
  if (!org || !product) notFound();
  const draft = drafts?.[0] ?? null;
  const { data: approvals } = draft
    ? await supabase.from("listing_approvals").select("id, final_title, final_description, final_points, note, created_at").eq("draft_id", draft.id).order("seq", { ascending: false })
    : { data: [] };
  const latestApproval = approvals?.[0] ?? null;
  const verified = (product.product_claims ?? []).filter((c) => c.status === "verified").length;
  const facts = {
    name: product.name, category: product.category, size: product.size, ingredients: product.ingredients, description: product.description,
    price: product.price_cents === null ? null : formatPrice(product.price_cents, product.currency),
  };
  const missing = missingForListing(facts, verified);
  const working = draft?.status === "pending" || draft?.status === "running";
  const l = (draft?.status === "completed" ? draft.listing : null) as Listing | null;
  const findings = (draft?.guard_findings ?? []) as GuardFinding[];
  const final = latestApproval
    ? { title: latestApproval.final_title, description: latestApproval.final_description, selling_points: latestApproval.final_points as string[] }
    : l;

  return (
    <>
      <AutoRefresh active={working} />
      <BrandTabs orgId={orgId} orgName={org.name} active="launch" />
      <p className="mt-6 text-sm opacity-60"><Link href={`/app/${orgId}/launch`} className="underline">Launch kit</Link></p>
      <div className="mt-2 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">{product.name}</h1>
          <p className="page-summary">
            <strong>{latestApproval ? "Listing approved" : working ? "Writing your listing" : l ? "Draft ready for you" : "No draft yet"}</strong>
            {" · "}
            {missing.length === 0 ? "fact sheet complete" : `${missing.length} ${missing.length === 1 ? "fact" : "facts"} missing`}
          </p>
        </div>
        <ActionForm action={requestListing.bind(null, orgId, productId)}>
          <button disabled={working} className={buttonClass}>{working ? "Writing your listing…" : draft ? "Write a fresh draft" : "Write my TikTok Shop listing"}</button>
        </ActionForm>
      </div>
      {sp.approved === "1" && <p className="mt-4 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-2 text-sm">Approved. Copy it into Seller Center when you&apos;re ready.</p>}

      <section className="mt-8 rounded-xl border border-current/15 p-5">
        <h2 className="text-lg font-semibold">Before you list</h2>
        {missing.length === 0 ? (
          <p className="mt-2 text-sm text-emerald-700">The fact sheet has everything a listing needs.</p>
        ) : (
          <>
            <p className="mt-1 text-sm opacity-70">Seller Center and shoppers will ask for these. The draft won&apos;t make them up.</p>
            <ul className="mt-3 space-y-1 text-sm">{missing.map((m) => <li key={m}>{m}</li>)}</ul>
            <Link href={`/app/${orgId}/products/${productId}`} className="mt-3 inline-block text-sm underline">Complete the fact sheet</Link>
          </>
        )}
        <p className="mt-3 text-xs opacity-60">Writing a listing uses AI (about 2–4 cents) and only your verified claims.</p>
      </section>

      {working && <p className="mt-6 rounded-xl border border-current/15 p-5 text-sm opacity-70">Claude is writing your listing… about 20–40 seconds.</p>}
      {draft?.status === "failed" && <p className="mt-6 text-sm text-red-700">That draft didn&apos;t finish: {draft.error}</p>}
      {draft?.status === "blocked" && <p className="mt-6 text-sm text-amber-700">Paused: {draft.error}</p>}

      {l && (
        <>
          {findings.length > 0 && (
            <ul className="mt-6 space-y-1 rounded-xl border border-current/15 p-5 text-sm">
              {findings.map((f, i) => <li key={i} className={f.level === "block" ? "text-red-700" : "text-amber-700"}><span className="font-semibold">{f.level === "block" ? "Blocked:" : "Check:"}</span> {f.message}</li>)}
            </ul>
          )}

          <section className="mt-6 grid gap-6 lg:grid-cols-[1.4fr_1fr]">
            <div className="rounded-xl border border-current/15 p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-lg font-semibold">{latestApproval ? "Approved listing" : "Listing draft"}</h2>
                {final && <CopyButton label="Copy for Seller Center" text={listingToText({ ...l, ...final })} />}
              </div>
              <p className="mt-4 text-xs opacity-60">Title</p>
              <p className="font-medium">{final?.title}</p>
              <p className="mt-4 text-xs opacity-60">Selling points</p>
              <ul className="mt-1 list-disc space-y-1 pl-5 text-sm">{(final?.selling_points ?? []).map((s, i) => <li key={i}>{s}</li>)}</ul>
              <p className="mt-4 text-xs opacity-60">Description</p>
              <p className="whitespace-pre-line text-sm leading-relaxed">{final?.description}</p>
              <p className="mt-4 text-xs opacity-60">Suggested category</p>
              <p className="text-sm">{l.category_suggestion}</p>
              <p className="mt-4 text-xs opacity-60">Search keywords</p>
              <p className="text-sm">{l.search_keywords.join(", ")}</p>
            </div>
            <div className="space-y-6">
              <div className="rounded-xl border border-current/15 p-5">
                <h2 className="text-lg font-semibold">Listing images to shoot</h2>
                <ol className="mt-3 list-decimal space-y-1 pl-5 text-sm">{l.image_shot_list.map((s, i) => <li key={i}>{s}</li>)}</ol>
              </div>
              <div className="rounded-xl border border-current/15 p-5">
                <h2 className="text-lg font-semibold">Two-week launch plan</h2>
                <ol className="mt-3 space-y-2 text-sm">{l.launch_plan.map((s, i) => <li key={i}><span className="font-medium">{s.when}:</span> {s.action}</li>)}</ol>
                <p className="mt-3 text-sm">
                  Next: <Link href={`/app/${orgId}/products/${productId}#ideas`} className="underline">get creative ideas</Link> for the first videos, then find creators for them.
                </p>
              </div>
              {l.compliance_notes.length > 0 && (
                <div className="rounded-xl border border-current/15 p-5">
                  <h2 className="text-lg font-semibold">Check with care</h2>
                  <ul className="mt-3 list-disc space-y-1 pl-5 text-sm">{l.compliance_notes.map((s, i) => <li key={i}>{s}</li>)}</ul>
                </div>
              )}
            </div>
          </section>

          {draft.guard_status !== "blocked" && (
            <section className="mt-6 rounded-xl border border-current/15 p-5">
              <h2 className="text-lg font-semibold">{latestApproval ? "Approve a new version" : "Edit and approve"}</h2>
              <ActionForm action={approveListing.bind(null, orgId, productId, draft.id)} className="mt-4 space-y-4 text-sm">
                <label className="field-label">Title<input name="title" maxLength={255} defaultValue={final?.title} className={inputClass} /></label>
                <label className="field-label">Selling points (one per line)<textarea name="points" rows={5} defaultValue={(final?.selling_points ?? []).join("\n")} className={inputClass} /></label>
                <label className="field-label">Description<textarea name="description" rows={8} maxLength={5000} defaultValue={final?.description} className={inputClass} /></label>
                <label className="field-label">Note (optional)<input name="note" maxLength={1000} className={inputClass} /></label>
                <button className={buttonClass}>Approve this listing</button>
                <p className="text-xs opacity-60">Your edits get the same safety check. Meravo never publishes: you paste the approved listing into Seller Center.</p>
              </ActionForm>
              {(approvals ?? []).length > 0 && (
                <ol className="mt-4 space-y-1 text-xs opacity-70">
                  {(approvals ?? []).map((a, i) => <li key={a.id}>Approved {when(a.created_at)}{i === 0 ? " · current" : ""}{a.note ? ` · “${a.note}”` : ""}</li>)}
                </ol>
              )}
            </section>
          )}
          <p className="mt-3 text-xs opacity-60">Drafted {when(draft.created_at)}{draft.cost_usd !== null ? ` · AI cost $${Number(draft.cost_usd).toFixed(4)}` : ""}</p>
        </>
      )}
    </>
  );
}

export default function ProductLaunchPage(props: PageProps<"/app/[orgId]/launch/[productId]">) {
  return (
    <main id="workspace-content" tabIndex={-1} className="workspace-page">
      <Suspense fallback={<p className="opacity-70">Loading…</p>}>
        <ProductLaunch params={props.params} searchParams={props.searchParams} />
      </Suspense>
    </main>
  );
}
