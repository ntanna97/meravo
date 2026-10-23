import { Wordmark } from "@/components/identity";
import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createBrand, signOut } from "./actions";
import { DemoButton } from "@/app/demo/demo-button";

export const metadata = { title: "Today · Meravo" };

async function Workspace() {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/login");

  // RLS means this only ever returns brands this person belongs to.
  const { data: brands, error } = await supabase
    .from("organizations")
    .select("id, name, created_at, memberships(role)")
    .order("created_at");

  if (error) throw new Error("Could not load your brands");

  // New accounts wait for Neil's approval before they can create a brand (the database enforces it too).
  const [{ data: approval }, { data: isAdmin }] = auth.user.is_anonymous
    ? [{ data: null }, { data: false }]
    : await Promise.all([
        supabase.from("account_approvals").select("status").eq("user_id", auth.user.id).maybeSingle(),
        supabase.rpc("is_platform_admin"),
      ]);
  const status = isAdmin ? "approved" : (approval?.status as string | undefined) ?? "pending";
  const { count: waiting } = isAdmin
    ? await supabase.from("account_approvals").select("user_id", { count: "exact", head: true }).eq("status", "pending")
    : { count: 0 };

  return (
    <>
      <p className="mt-2 opacity-70">
        {auth.user.is_anonymous ? "You're exploring the demo. Nothing here is a real brand." : `Signed in as ${auth.user.email}`}
      </p>

      {brands && brands.length > 0 ? (
        <section className="mt-10">
          <h2 className="text-sm font-medium uppercase tracking-[0.15em] opacity-60">
            Your brands
          </h2>
          <ul className="mt-3 divide-y divide-current/10 rounded-xl border border-current/15">
            {brands.map((b) => (
              <li key={b.id}>
                <Link
                  href={`/app/${b.id}/today`}
                  className="flex items-center justify-between px-5 py-4 hover:bg-current/5"
                >
                  <span className="font-medium">{b.name}</span>
                  <span className="text-sm opacity-60">
                    {b.memberships?.[0]?.role ?? "member"} · Open →
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          {!auth.user.is_anonymous && status === "approved" && (
            <details className="mt-4 rounded-xl border border-current/15 p-4">
              <summary className="cursor-pointer font-medium">+ Create another brand</summary>
              <form action={createBrand} className="mt-3 flex gap-2">
                <input
                  name="name"
                  required
                  maxLength={120}
                  aria-label="New brand name"
                  placeholder="Brand name, e.g. Glow Co (test)"
                  className="flex-1 rounded-lg border border-current/20 bg-transparent px-4 py-2 outline-none focus:border-current/60"
                />
                <button className="rounded-lg bg-foreground px-4 py-2 font-medium text-background">Create</button>
              </form>
            </details>
          )}
        </section>
      ) : auth.user.is_anonymous ? null : status !== "approved" ? (
        <section className="mt-10 rounded-xl border border-current/15 p-5">
          <h2 className="font-medium">{status === "declined" ? "This account wasn't approved" : "Your account is waiting for approval"}</h2>
          <p className="mt-1 text-sm opacity-70">
            {status === "declined"
              ? "Meravo is invite-only for now. If you think this is a mistake, reply to the person who shared Meravo with you."
              : "Meravo is invite-only for now. We'll approve your account shortly. Meanwhile, you can explore the demo brand."}
          </p>
          {status !== "declined" && <div className="mt-4 max-w-xs"><DemoButton className="secondary-button" label="Explore the demo brand" /></div>}
        </section>
      ) : (
        <section className="mt-10 rounded-xl border border-current/15 p-5">
          <h2 className="font-medium">Create your brand</h2>
          <p className="mt-1 text-sm opacity-70">
            Give your team a private home for product knowledge, creative
            decisions and growth evidence.
          </p>
          <label htmlFor="brand-name" className="mt-4 block text-sm font-medium">Brand name</label>
          <form action={createBrand} className="mt-4 flex gap-2">
            <input
              name="name"
              required
              maxLength={120}
              id="brand-name"
              placeholder="Brand name"
              className="flex-1 rounded-lg border border-current/20 bg-transparent px-4 py-2 outline-none focus:border-current/60"
            />
            <button className="rounded-lg bg-foreground px-4 py-2 font-medium text-background">
              Create
            </button>
          </form>
        </section>
      )}

      {isAdmin && (
        <p className="mt-8 text-sm">
          <Link href="/admin/access" className="underline">Approve new accounts</Link>
          {waiting ? <span className="ml-2 rounded-full bg-[var(--accent)] px-2 py-0.5 text-xs text-white">{waiting} waiting</span> : null}
        </p>
      )}
      <div className="mt-10 flex flex-wrap items-center gap-6">
        {!auth.user.is_anonymous && (
          <Link href="/account/password" className="text-sm underline opacity-70 hover:opacity-100">
            Set or change your password
          </Link>
        )}
        <form action={signOut}>
          <button className="text-sm underline opacity-70 hover:opacity-100">
            {auth.user.is_anonymous ? "Leave the demo" : "Sign out"}
          </button>
        </form>
      </div>
    </>
  );
}

export default function AppHome() {
  return (
    <main className="brand-picker">
      <Wordmark />
      <h1 className="text-3xl font-semibold tracking-tight">
        Choose a brand
      </h1>
      <Suspense
        fallback={<p className="mt-2 opacity-70">Loading your brands…</p>}
      >
        <Workspace />
      </Suspense>
    </main>
  );
}
