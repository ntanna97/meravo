import { Suspense } from "react";
import { createClient } from "@/lib/supabase/server";
import { PrintButton } from "@/components/print-button";
import { ReportView } from "@/components/agency/report-view";
import type { ReportBody } from "@/lib/agency/report";

export const metadata = { title: "Weekly report", robots: { index: false, follow: false }, referrer: "no-referrer" as const };

// Public page behind a client report link. No sign-in. Everything comes from public.shared_client_report(token),
// which only answers for a link that is live; the report is a frozen snapshot, so nothing else is read.
async function Body({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const supabase = await createClient();
  const { data } = /^[a-f0-9]{64}$/.test(token) ? await supabase.rpc("shared_client_report", { p_token: token }) : { data: null };
  const s = data as { brand: string; body: ReportBody; expires_at: string } | null;
  if (!s || s.body?.version !== 1 || !Array.isArray(s.body.channels)) {
    return (
      <div className="mx-auto max-w-md py-20 text-center">
        <h1 className="text-2xl font-semibold">This link isn&apos;t working</h1>
        <p className="mt-3 opacity-80">It may have been turned off or expired. Ask your agency for a new one.</p>
      </div>
    );
  }
  return (
    <div className="mx-auto max-w-3xl px-5 py-10">
      <div className="flex items-center justify-between gap-4 print:hidden"><h1 className="text-sm font-semibold uppercase tracking-wide" style={{ letterSpacing: "0.04em" }}>Weekly report</h1><PrintButton /></div>
      <div className="mt-6"><ReportView brand={s.brand} body={s.body} /></div>
    </div>
  );
}

export default function Page(props: { params: Promise<{ token: string }> }) {
  return (
    <main>
      <Suspense fallback={<p className="p-10 opacity-70">Opening the report…</p>}>
        <Body {...props} />
      </Suspense>
    </main>
  );
}
