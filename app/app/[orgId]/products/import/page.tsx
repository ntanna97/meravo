import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { ImportWizard } from "./import-wizard";

export const metadata = { title: "Import products · Meravo" };

async function ImportShell({ params }: { params: Promise<{ orgId: string }> }) {
  const { orgId } = await params;
  const supabase = await createClient();
  const { data: org } = await supabase.from("organizations").select("id, name").eq("id", orgId).maybeSingle();
  if (!org) notFound();
  return (
    <>
      <p className="text-sm opacity-60">
        <Link href="/app" className="underline">Your brands</Link> /{" "}
        <Link href={`/app/${orgId}/products`} className="underline">{org.name}</Link>
      </p>
      <h1 className="mt-2 text-3xl font-semibold tracking-tight">Import products from a spreadsheet</h1>
      <p className="page-summary">Pick a CSV, check the columns we matched, then import · nothing is saved until you confirm</p>
      <ImportWizard orgId={orgId} />
    </>
  );
}

export default function ImportPage(props: PageProps<"/app/[orgId]/products/import">) {
  return (
    <main id="workspace-content" tabIndex={-1} className="workspace-page">
      <Suspense fallback={<p className="opacity-70">Loading…</p>}>
        <ImportShell params={props.params} />
      </Suspense>
    </main>
  );
}
