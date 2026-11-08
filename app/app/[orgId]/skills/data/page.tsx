import { redirect } from "next/navigation";

// Data feeds moved onto "Your data" (one place for every upload).
export default async function Page({ params }: { params: Promise<{ orgId: string }> }) {
  const { orgId } = await params;
  redirect(`/app/${orgId}/data#ad-reports`);
}
