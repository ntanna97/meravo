import Link from "next/link";

/** Where a page used to have its own upload box: one link to "Your data", which recognises every file. */
export function DataLink({ orgId, what, hint }: { orgId: string; what: string; hint?: string }) {
  return (
    <div className="mt-3 flex flex-wrap items-center gap-3 text-sm">
      <Link href={`/app/${orgId}/data`} className="secondary-button">Upload on Your data</Link>
      <span className="opacity-70">{what}{hint ? ` ${hint}` : ""}</span>
    </div>
  );
}
