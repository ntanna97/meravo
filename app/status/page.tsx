import { Suspense } from "react";
import { shopifyConfig } from "@/lib/shopify/shopify";
import { connection } from "next/server";
import { availableProviders } from "@/lib/tiktok/config";
import { runs } from "@trigger.dev/sdk";
import { workerSelfCheck, describeWorkerError } from "@/lib/db/worker";

export const metadata = { title: "Status · Meravo" };

type Check = { name: string; ok: boolean; detail: string };

async function checkDatabase(): Promise<Check> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) {
    return { name: "Supabase (pantry)", ok: false, detail: "Settings are missing." };
  }
  try {
    const res = await fetch(`${url}/auth/v1/health`, {
      headers: { apikey: key },
      cache: "no-store",
    });
    return res.ok
      ? { name: "Supabase (pantry)", ok: true, detail: "Connected." }
      : { name: "Supabase (pantry)", ok: false, detail: `Answered with an error (${res.status}).` };
  } catch {
    return { name: "Supabase (pantry)", ok: false, detail: "Could not be reached." };
  }
}

async function checkKitchen(): Promise<Check> {
  const name = "Trigger.dev (kitchen)";
  if (!process.env.TRIGGER_SECRET_KEY) {
    return { name, ok: false, detail: "Not connected yet (no key)." };
  }
  try {
    // Read-only: asks the kitchen for its latest order. Never starts a job.
    const page = await runs.list({ limit: 1 });
    const latest = page.data[0];
    return {
      name,
      ok: true,
      detail: latest ? `Connected. Last order: ${latest.status.toLowerCase()}.` : "Connected. No orders yet.",
    };
  } catch {
    return { name, ok: false, detail: "Could not be reached." };
  }
}

async function checkAi(): Promise<Check> {
  const name = "AI chef (Claude) + receipt book (Langfuse)";
  if (!process.env.TRIGGER_SECRET_KEY) return { name, ok: false, detail: "Kitchen not connected here." };
  try {
    const page = await runs.list({ taskIdentifier: "ai-check", limit: 1 });
    const last = page.data[0];
    if (!last) return { name, ok: false, detail: "Not checked yet (run ai-check)." };
    return last.status === "COMPLETED"
      ? { name, ok: true, detail: `Working (checked ${new Date(last.createdAt).toLocaleDateString("en-US")}).` }
      : { name, ok: false, detail: `Last check: ${last.status.toLowerCase()}.` };
  } catch {
    return { name, ok: false, detail: "Could not be reached." };
  }
}

async function checkApify(): Promise<Check> {
  const name = "Content collector (Apify)";
  if (!process.env.TRIGGER_SECRET_KEY) return { name, ok: false, detail: "Kitchen not connected here." };
  try {
    const page = await runs.list({ taskIdentifier: "apify-check", limit: 1 });
    const last = page.data[0];
    if (!last) return { name, ok: false, detail: "Not checked yet (run apify-check)." };
    return last.status === "COMPLETED"
      ? { name, ok: true, detail: `Working (checked ${new Date(last.createdAt).toLocaleDateString("en-US")}).` }
      : { name, ok: false, detail: `Last check: ${last.status.toLowerCase()}.` };
  } catch {
    return { name, ok: false, detail: "Could not be reached." };
  }
}

async function checkKitchenKey(): Promise<Check> {
  const name = "Kitchen key (one brand only)";
  try {
    const r = await workerSelfCheck();
    return r.ok
      ? { name, ok: true, detail: "Works, and sees nothing without a brand." }
      : { name, ok: false, detail: "Key works but is NOT locked down. Stop and fix." };
  } catch (err) {
    return { name, ok: false, detail: describeWorkerError(err) };
  }
}

async function Checks() {
  await connection(); // check live on every visit, not once at build time
  const checks: Check[] = [
    { name: "Website (dining room)", ok: true, detail: "You're looking at it." },
    await checkDatabase(),
    await checkKitchen(),
    await checkKitchenKey(),
    await checkAi(),
    await checkApify(),
    { name: "Shopify connection", ok: Boolean(shopifyConfig()), detail: shopifyConfig() ? "App settings present. Each brand connects in Connections." : "Waiting for the Meravo Shopify app keys (SHOPIFY_CLIENT_ID / SECRET) and SHOPIFY_CONNECTIONS_ENABLED." },
    { name: "Creator email (Resend webhook)", ok: Boolean(process.env.RESEND_WEBHOOK_SECRET), detail: process.env.RESEND_WEBHOOK_SECRET ? "Webhook secret present. The sending key lives in the kitchen." : "Waiting for RESEND_WEBHOOK_SECRET." },
    { name: "TikTok client connections", ok: availableProviders().length === 3 && Boolean(process.env.TRIGGER_SECRET_KEY), detail: availableProviders().length === 3 ? "App settings present. Verify each brand in Connections." : "Awaiting approved TikTok apps and secure configuration." },
  ];
  const allOk = checks.every((c) => c.ok);

  return (
    <>
      <p className="mt-2 opacity-70">
        {allOk ? "Everything is connected." : "Something isn't connected yet."}
      </p>
      <ul className="mt-8 divide-y divide-current/10 rounded-xl border border-current/15">
        {checks.map((c) => (
          <li key={c.name} className="flex items-center justify-between gap-4 px-5 py-4">
            <span className="font-medium">{c.name}</span>
            <span className={c.ok ? "text-emerald-600" : "text-red-600"}>
              <span aria-hidden="true" className={`mr-2 inline-block h-2 w-2 rounded-full align-middle ${c.ok ? "bg-emerald-600" : "border border-red-600"}`} />
              {c.detail}
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-6 text-sm opacity-60">Checked {new Date().toUTCString()}</p>
    </>
  );
}

export default function StatusPage() {
  return (
    <main className="mx-auto w-full max-w-xl flex-1 px-6 py-20">
      <h1 className="text-3xl font-semibold tracking-tight">Meravo status</h1>
      <Suspense fallback={<p className="mt-2 opacity-70">Checking…</p>}>
        <Checks />
      </Suspense>
    </main>
  );
}
