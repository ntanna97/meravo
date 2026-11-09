import { EmptyState } from "@/components/empty-state";
import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { ActionForm } from "@/components/action-form";
import { addProduct } from "./actions";
import { formatPrice, inputClass, buttonClass } from "@/lib/ui";
import { BrandTabs, ScoreBadge } from "@/components/brand-tabs";
import { productScore } from "@/lib/completeness";

export const metadata = { title: "Products · Meravo" };

async function ProductList({ params }: { params: Promise<{ orgId: string }> }) {
  const { orgId } = await params;
  const supabase = await createClient();

  const { data: org, error: orgError } = await supabase
    .from("organizations")
    .select("id, name")
    .eq("id", orgId)
    .maybeSingle();
  if ([orgError].some(Boolean))
    throw new Error("Could not load this workspace view");
  if (!org) notFound(); // not your brand, or doesn't exist: same answer

  const { data: products, error: productsError } = await supabase
    .from("products")
    .select(
      "id, name, category, price_cents, currency, size, ingredients, description, product_claims(status)",
    )
    .eq("org_id", orgId)
    .order("created_at", { ascending: false });

  if (productsError) throw new Error("Could not load your catalog");
  const allClaims = (products ?? []).flatMap((p) => p.product_claims ?? []);
  const claimTotal = allClaims.length;
  const verifiedTotal = allClaims.filter((c) => c.status === "verified").length;

  return (
    <>
      <BrandTabs orgId={orgId} orgName={org.name} active="products" />
      <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-semibold tracking-tight">Products</h1>
        <Link
          href={`/app/${orgId}/products/import`}
          className="rounded-lg border border-current/20 px-4 py-2 text-sm font-medium hover:bg-current/5"
        >
          Import from spreadsheet
        </Link>
      </div>

      <p className="page-summary">
        {products && products.length > 0 ? (
          <>
            <strong>
              {products.length} {products.length === 1 ? "product" : "products"}
            </strong>{" "}
            · {verifiedTotal} of {claimTotal} claims verified
          </>
        ) : (
          "Your catalog, ingredients and verified claims: the facts behind every idea"
        )}
      </p>
      {products && products.length > 0 ? (
        <ul className="mt-8 divide-y divide-current/10 rounded-xl border border-current/15">
          {products.map((p) => {
            const claims = p.product_claims ?? [];
            const verified = claims.filter(
              (c) => c.status === "verified",
            ).length;
            return (
              <li key={p.id}>
                <Link
                  href={`/app/${orgId}/products/${p.id}`}
                  className="flex items-center justify-between gap-4 px-5 py-4 hover:bg-current/5"
                >
                  <span>
                    <span className="font-medium">{p.name}</span>
                    {p.category && (
                      <span className="ml-2 text-sm opacity-60">
                        {p.category}
                      </span>
                    )}
                  </span>
                  <span className="text-right text-sm opacity-70">
                    {formatPrice(p.price_cents, p.currency)}
                    <br />
                    {verified}/{claims.length} claims verified
                    <br />
                    <ScoreBadge
                      percent={
                        productScore({ ...p, verified_claims: verified })
                          .percent
                      }
                    />
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      ) : (
        <EmptyState
          icon="products"
          title="Every good idea starts with product truth."
          description="Add a product or import your catalog. Ingredients, positioning and verified claims become the foundation of your creative work."
          href="#add-product"
          action="Add your first product"
        />
      )}

      <section
        id="add-product"
        className="mt-12 rounded-xl border border-current/15 p-5"
      >
        <h2 className="font-medium">Add a product</h2>
        <ActionForm
          action={addProduct.bind(null, orgId)}
          className="mt-4 grid gap-3 sm:grid-cols-2"
        >
          <label className="field-label sm:col-span-2">
            Product name *
            <input
              name="name"
              required
              maxLength={200}
              placeholder="Product name *"
              className={`${inputClass}`}
            />
          </label>
          <label className="field-label">
            Category
            <input
              name="category"
              maxLength={100}
              placeholder="Category (e.g. Serum)"
              className={inputClass}
            />
          </label>
          <label className="field-label">
            Price (USD)
            <input
              name="price"
              inputMode="decimal"
              placeholder="Price in USD (e.g. 28.50)"
              className={inputClass}
            />
          </label>
          <label className="field-label sm:col-span-2">
            Size
            <input
              name="size"
              maxLength={100}
              placeholder="Size (e.g. 30 ml)"
              className={`${inputClass}`}
            />
          </label>
          <label className="field-label sm:col-span-2">
            Ingredients
            <textarea
              name="ingredients"
              rows={3}
              placeholder="Ingredients (paste the full list)"
              className={`${inputClass}`}
            />
          </label>
          <label className="field-label sm:col-span-2">
            Description
            <textarea
              name="description"
              rows={3}
              placeholder="Short description"
              className={`${inputClass}`}
            />
          </label>
          <button className={`${buttonClass} sm:col-span-2`}>
            Save product
          </button>
        </ActionForm>
      </section>
    </>
  );
}

export default function ProductsPage(
  props: PageProps<"/app/[orgId]/products">,
) {
  return (
    <main id="workspace-content" tabIndex={-1} className="workspace-page">
      <Suspense fallback={<p className="opacity-70">Loading products…</p>}>
        <ProductList params={props.params} />
      </Suspense>
    </main>
  );
}
