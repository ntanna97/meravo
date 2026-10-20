import { Suspense } from "react";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { WorkspaceShell } from "@/components/workspace-shell";

async function BrandWorkspace({
  children,
  params,
}: LayoutProps<"/app/[orgId]">) {
  const { orgId } = await params;
  const supabase = await createClient();
  const { data: org, error } = await supabase
    .from("organizations")
    .select("id, name")
    .eq("id", orgId)
    .maybeSingle();
  if (error) throw new Error("Workspace could not be loaded");
  if (!org) notFound();
  return (
    <WorkspaceShell orgId={org.id} orgName={org.name}>
      {children}
    </WorkspaceShell>
  );
}

export default function Layout(props: LayoutProps<"/app/[orgId]">) {
  return (
    <Suspense
      fallback={
        <div className="page-loading" role="status">
          Opening your workspace…
        </div>
      }
    >
      <BrandWorkspace {...props} />
    </Suspense>
  );
}
