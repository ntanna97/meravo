import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { ActionForm } from "@/components/action-form";
import { addClaim, setClaimStatus } from "../actions";
import { formatPrice, inputClass, buttonClass, SOURCE_LABELS } from "@/lib/ui";
import { ScoreBadge } from "@/components/brand-tabs";
import { productScore } from "@/lib/completeness";
import { FactCheckPanel } from "./fact-check-panel";
import { HypothesisPanel } from "./hypothesis-panel";
import { Status, type Tone } from "@/components/status";

export const metadata = { title: "Product · Meravo" };

const STATUS_TONE: Record<string, Tone> = {
  verified: "good",
  unverified: "warn",
  rejected: "urgent",
};

function Fact({ label, value }: { label: string; value: string | null }) {
  return (
    <div>
      <dt className="text-sm opacity-60">{label}</dt>
      <dd className={value ? "mt-0.5 whitespace-pre-wrap" : "mt-0.5 italic opacity-60"}>{value ?? "Missing"}</dd>
    </div>
  );
}

async function ProductDetail({ params }: { params: Promise<{ orgId: string; productId: string }> }) {
  const { orgId, productId } = await params;
  const supabase = await createClient();

  const { data: product } = await supabase
    .from("products")
    .select("*, organizations(name)")
    .eq("id", productId)
    .eq("org_id", orgId)
    .maybeSingle();
  if (!product) notFound();

  const [{ data: claims }, { data: history }, { data: lastCheck }] = await Promise.all([
    supabase.from("product_claims").select("*").eq("product_id", productId).order("created_at"),
    supabase
      .from("audit_events")
      .select("id, table_name, action, created_at")
      .eq("org_id", orgId)
      .order("created_at", { ascending: false })
      .limit(10),
    supabase
      .from("fact_checks")
      .select("id, status, summary, findings, cost_usd, error, created_at")
      .eq("product_id", productId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);

  const score = productScore({
    ...product,
    verified_claims: (claims ?? []).filter((c) => c.status === "verified").length,
  });

  return (
    <>
      <p className="text-sm opacity-60">
        <Link href="/app" className="underline">Your brands</Link> /{" "}
        <Link href={`/app/${orgId}/products`} className="underline">{product.organizations?.name}</Link>
      </p>
      <h1 className="mt-2 text-3xl font-semibold tracking-tight">{product.name}</h1>
      <p className="page-summary">
        <ScoreBadge percent={score.percent} />
        {" · "}<strong>{(claims ?? []).filter((c) => c.status === "verified").length} of {(claims ?? []).length}</strong> claims verified
        {score.missing.length > 0 && <span className="text-amber-600"> · Missing: {score.missing.join(", ")}</span>}
      </p>

      <dl className="mt-8 grid gap-5 rounded-xl border border-current/15 p-5 sm:grid-cols-3">
        <Fact label="Category" value={product.category} />
        <Fact label="Price" value={product.price_cents === null ? null : formatPrice(product.price_cents, product.currency)} />
        <Fact label="Size" value={product.size} />
        <div className="sm:col-span-3"><Fact label="Ingredients" value={product.ingredients} /></div>
        <div className="sm:col-span-3"><Fact label="Description" value={product.description} /></div>
      </dl>

      <FactCheckPanel orgId={orgId} productId={productId} check={lastCheck} />

      <HypothesisPanel orgId={orgId} productId={productId} />

      <section className="mt-12">
        <h2 className="text-xl font-semibold">Claims</h2>
        <p className="mt-1 text-sm opacity-70">
          Only <span className="text-emerald-600">verified</span> claims, with a source, will ever be used by Meravo&apos;s AI.
        </p>
        {claims && claims.length > 0 ? (
          <ul className="mt-4 space-y-3">
            {claims.map((c) => (
              <li key={c.id} className="rounded-xl border border-current/15 p-4">
                <p className="font-medium">&ldquo;{c.claim_text}&rdquo;</p>
                <p className="mt-1 text-sm opacity-70">
                  <Status tone={STATUS_TONE[c.status] ?? "neutral"}>{c.status}</Status> · {SOURCE_LABELS[c.source_type]}
                  {c.source_url && (
                    <> · <a href={c.source_url} target="_blank" rel="noopener noreferrer nofollow" className="underline">source link</a></>
                  )}
                </p>
                {c.source_note && <p className="mt-1 text-sm opacity-70">Note: {c.source_note}</p>}
                <div className="mt-3 flex flex-wrap gap-2 text-sm">
                  {c.status !== "verified" && (
                    <ActionForm action={setClaimStatus.bind(null, orgId, productId, c.id, "verified")} className="flex flex-wrap gap-2">
                      <button className="rounded-md border border-emerald-600/40 px-3 py-1 text-emerald-700">Mark verified</button>
                    </ActionForm>
                  )}
                  {c.status !== "rejected" && (
                    <ActionForm action={setClaimStatus.bind(null, orgId, productId, c.id, "rejected")}>
                      <button className="rounded-md border border-current/20 px-3 py-1">Reject</button>
                    </ActionForm>
                  )}
                  {c.status !== "unverified" && (
                    <ActionForm action={setClaimStatus.bind(null, orgId, productId, c.id, "unverified")}>
                      <button className="rounded-md border border-current/20 px-3 py-1">Back to unverified</button>
                    </ActionForm>
                  )}
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-4 opacity-70">No claims yet.</p>
        )}

        <div className="mt-6 rounded-xl border border-current/15 p-5">
          <h3 className="font-medium">Add a claim</h3>
          <ActionForm action={addClaim.bind(null, orgId, productId)} className="mt-4 grid gap-3 sm:grid-cols-2">
            <input name="claim_text" required maxLength={500} placeholder='Claim, e.g. "Hydrates for 24 hours" *' className={`${inputClass} sm:col-span-2`} />
            <select name="source_type" defaultValue="brand_supplied" className={inputClass}>
              {Object.entries(SOURCE_LABELS).map(([v, l]) => (
                <option key={v} value={v}>{l}</option>
              ))}
            </select>
            <input name="source_url" type="url" aria-label="Source link (https://…)" placeholder="Source link (https://…)" className={inputClass} />
            <input name="source_note" maxLength={2000} aria-label="Source note (e.g. 2025 in-house study, n=30)" placeholder="Source note (e.g. 2025 in-house study, n=30)" className={`${inputClass} sm:col-span-2`} />
            <button className={`${buttonClass} sm:col-span-2`}>Save claim (starts unverified)</button>
          </ActionForm>
        </div>
      </section>

      <section className="mt-12">
        <h2 className="text-xl font-semibold">Recent history</h2>
        <p className="mt-1 text-sm opacity-70">Every change is written down here and can&apos;t be erased.</p>
        <ul className="mt-3 space-y-1 text-sm opacity-80">
          {(history ?? []).map((h) => (
            <li key={h.id}>
              {new Date(h.created_at).toLocaleString("en-US", { timeZone: "America/New_York" })} ·{" "}
              {h.table_name === "products" ? "product" : "claim"} {h.action === "insert" ? "added" : h.action === "update" ? "changed" : "deleted"}
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}

export default function ProductPage(props: PageProps<"/app/[orgId]/products/[productId]">) {
  return (
    <main id="workspace-content" tabIndex={-1} className="workspace-page">
      <Suspense fallback={<p className="opacity-70">Loading product…</p>}>
        <ProductDetail params={props.params} />
      </Suspense>
    </main>
  );
}
