import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { AutoRefresh } from "./auto-refresh";
import { Status } from "@/components/status";

export const metadata = { title: "Import status · Meravo" };

const LABEL: Record<string, string> = {
  pending: "Waiting for the kitchen…",
  running: "The kitchen is importing your products…",
  completed: "Done",
  failed: "Something went wrong",
};

type Skip = { row: number; name: string | null; reason: string };

async function ImportStatus({
  params,
  searchParams,
}: {
  params: Promise<{ orgId: string; importId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { orgId, importId } = await params;
  const sp = await searchParams;
  const startError = typeof sp.e === "string" ? sp.e : null;

  const supabase = await createClient();
  const { data: imp } = await supabase
    .from("product_imports")
    .select("id, file_name, status, total_rows, added_count, skipped_count, skipped, error, created_at, completed_at, organizations(name)")
    .eq("id", importId)
    .eq("org_id", orgId)
    .maybeSingle();
  if (!imp) notFound();

  const working = imp.status === "pending" || imp.status === "running";
  const skipped = (imp.skipped ?? []) as Skip[];
  // The kitchen stores warnings on added rows in the same list, prefixed "Added, but:". Show them apart.
  const addedWithNote = skipped.filter((s) => s.reason.startsWith("Added, but"));
  const notAdded = skipped.filter((s) => !s.reason.startsWith("Added, but"));

  return (
    <>
      <AutoRefresh active={working && !startError} />
      <p className="text-sm opacity-60">
        <Link href="/app" className="underline">Your brands</Link> /{" "}
        <Link href={`/app/${orgId}/products`} className="underline">{(imp.organizations as unknown as { name: string } | null)?.name}</Link>
      </p>
      <h1 className="mt-2 text-3xl font-semibold tracking-tight">Import: {imp.file_name}</h1>
      <p className="page-summary">
        {imp.status === "completed" ? (
          <>
            <strong>{imp.added_count} added</strong> · {imp.skipped_count} skipped · out of {imp.total_rows} rows
          </>
        ) : imp.status === "failed" ? (
          "Nothing was imported"
        ) : (
          <>
            <strong>{imp.total_rows} rows</strong> importing · this page updates by itself
          </>
        )}
      </p>

      <div className="mt-8 rounded-xl border border-current/15 p-5">
        <p className="font-medium">
          <Status tone={imp.status === "completed" ? "good" : imp.status === "failed" ? "urgent" : "info"}>{LABEL[imp.status]}</Status>
        </p>
        {startError && <p className="mt-2 text-sm text-red-600">{startError}</p>}
        {imp.status === "completed" && (
          <p className="mt-2">
            <strong>{imp.added_count}</strong> added · <strong>{imp.skipped_count}</strong> skipped · out of {imp.total_rows} rows
          </p>
        )}
        {imp.status === "failed" && (
          <p className="mt-2 text-sm opacity-80">
            Nothing was imported (it&apos;s all-or-nothing). {imp.error ? `Reason: ${imp.error}` : ""}
          </p>
        )}
        {working && <p className="mt-2 text-sm opacity-70">{imp.total_rows} rows. This page updates by itself.</p>}
      </div>

      {notAdded.length > 0 && (
        <section className="mt-8">
          <h2 className="text-lg font-semibold">Skipped ({notAdded.length})</h2>
          <ul className="mt-3 max-h-96 divide-y divide-current/10 overflow-auto rounded-xl border border-current/15 text-sm">
            {notAdded.map((s, i) => (
              <li key={i} className="px-4 py-2">
                Row {s.row}
                {s.name ? ` · ${s.name}` : ""} · <span className="opacity-70">{s.reason}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {addedWithNote.length > 0 && (
        <section className="mt-8">
          <h2 className="text-lg font-semibold">Added, but worth a look ({addedWithNote.length})</h2>
          <ul className="mt-3 max-h-96 divide-y divide-current/10 overflow-auto rounded-xl border border-current/15 text-sm">
            {addedWithNote.map((s, i) => (
              <li key={i} className="px-4 py-2">
                Row {s.row}
                {s.name ? ` · ${s.name}` : ""} · <span className="opacity-70">{s.reason.replace(/^Added, but: /, "")}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <Link href={`/app/${orgId}/products`} className="mt-8 inline-block underline">
        Back to products
      </Link>
    </>
  );
}

export default function ImportStatusPage(props: PageProps<"/app/[orgId]/products/import/[importId]">) {
  return (
    <main id="workspace-content" tabIndex={-1} className="workspace-page">
      <Suspense fallback={<p className="opacity-70">Loading…</p>}>
        <ImportStatus params={props.params} searchParams={props.searchParams} />
      </Suspense>
    </main>
  );
}
