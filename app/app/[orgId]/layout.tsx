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
    .select("id, name, is_demo")
    .eq("id", orgId)
    .maybeSingle();
  if (error) throw new Error("Workspace could not be loaded");
  if (!org) notFound();
  let demo: { owner: boolean; anonymous: boolean } | null = null;
  if (org.is_demo) {
    const { data: { user } } = await supabase.auth.getUser();
    const { data: mine } = user
      ? await supabase.from("memberships").select("role").eq("org_id", orgId).eq("user_id", user.id).maybeSingle()
      : { data: null };
    demo = { owner: mine?.role === "owner", anonymous: Boolean(user?.is_anonymous) };
  }
  // The public skincare sales tracker only appears once it has a snapshot (platform admins always see it, to switch it on).
  const [{ data: runs }, { data: admin }] = await Promise.all([
    supabase.from("market_runs").select("id").eq("status", "completed").limit(1),
    supabase.rpc("is_platform_admin"),
  ]);
  const hide = (runs ?? []).length === 0 && admin !== true ? ["market"] : [];
  return (
    <WorkspaceShell orgId={org.id} orgName={org.name} demo={demo} hide={hide}>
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
