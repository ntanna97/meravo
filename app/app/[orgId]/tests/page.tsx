import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { BrandTabs } from "@/components/brand-tabs";
import { METRICS, STATUS_LABEL, type MetricKey } from "@/lib/experiments/plan";

export const metadata = { title: "Tests · Meravo" };


async function Tests({ params }: { params: Promise<{ orgId: string }> }) {
  const { orgId } = await params;
  const supabase = await createClient();
  const [{ data: org }, { data: tests }] = await Promise.all([
    supabase.from("organizations").select("id, name").eq("id", orgId).maybeSingle(),
    supabase
      .from("experiments")
      .select("id, code, status, primary_metric, daily_budget_per_variant_usd, days, start_date, created_at, products(name), creative_hypotheses(title)")
      .eq("org_id", orgId)
      .order("created_at", { ascending: false })
      .limit(100),
  ]);
  if (!org) notFound();
  type Row = {
    id: string; code: string; status: string; primary_metric: MetricKey; daily_budget_per_variant_usd: number; days: number;
    start_date: string | null; created_at: string; products: { name: string } | null; creative_hypotheses: { title: string } | null;
  };
  const rows = (tests ?? []) as unknown as Row[];

  return (
    <>
      <BrandTabs orgId={orgId} orgName={org.name} active="tests" />
      <h1 className="mt-6 text-3xl font-semibold tracking-tight">Tests</h1>
      <p className="mt-2 max-w-2xl text-sm opacity-70">
        A/B tests of approved creative ideas. Plan a test from an approved idea on a product page. Meravo checks whether the
        budget is big enough to tell the versions apart, then locks the plan when you approve it. Meravo never spends money:
        you set up the ads in TikTok Ads Manager using the steps it gives you.
      </p>
      {rows.length === 0 ? (
        <p className="mt-8 rounded-xl border border-current/15 p-5 text-sm opacity-70">
          No tests yet. Open a product, approve a creative idea, then click <span className="font-medium">Plan a test</span>.
        </p>
      ) : (
        <ul className="mt-8 divide-y divide-current/10 rounded-xl border border-current/15 text-sm">
          {rows.map((t) => {
            const s = STATUS_LABEL[t.status] ?? STATUS_LABEL.draft;
            return (
              <li key={t.id}>
                <Link href={`/app/${orgId}/tests/${t.id}`} className="flex flex-wrap items-baseline justify-between gap-3 px-4 py-3 hover:bg-current/5">
                  <span className="min-w-0 flex-1">
                    <span className="font-medium">{t.code}</span> · {t.creative_hypotheses?.title ?? "Idea"}
                    <span className="block text-xs opacity-60">
                      {t.products?.name} · {METRICS[t.primary_metric]?.label ?? t.primary_metric} · ${Number(t.daily_budget_per_variant_usd)}/day per version × {t.days} days
                      {t.start_date ? ` · starts ${t.start_date}` : ""}
                    </span>
                  </span>
                  <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${s.cls}`}>{s.text}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

export default function TestsPage(props: PageProps<"/app/[orgId]/tests">) {
  return (
    <main className="mx-auto w-full max-w-5xl flex-1 px-6 py-16">
      <Suspense fallback={<p className="opacity-70">Loading tests…</p>}>
        <Tests params={props.params} />
      </Suspense>
    </main>
  );
}
