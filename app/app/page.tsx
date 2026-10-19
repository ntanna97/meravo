import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createBrand, signOut } from "./actions";

export const metadata = { title: "Today · Meravo" };

async function Workspace() {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/login");

  // RLS means this only ever returns brands this person belongs to.
  const { data: brands } = await supabase
    .from("organizations")
    .select("id, name, created_at, memberships(role)")
    .order("created_at");

  return (
    <>
      <p className="mt-2 opacity-70">Signed in as {auth.user.email}</p>

      {brands && brands.length > 0 ? (
        <section className="mt-10">
          <h2 className="text-sm font-medium uppercase tracking-[0.15em] opacity-60">Your brands</h2>
          <ul className="mt-3 divide-y divide-current/10 rounded-xl border border-current/15">
            {brands.map((b) => (
              <li key={b.id}>
                <Link href={`/app/${b.id}/products`} className="flex items-center justify-between px-5 py-4 hover:bg-current/5">
                  <span className="font-medium">{b.name}</span>
                  <span className="text-sm opacity-60">{b.memberships?.[0]?.role ?? "member"} · Products →</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : (
        <section className="mt-10 rounded-xl border border-current/15 p-5">
          <h2 className="font-medium">Create your brand</h2>
          <p className="mt-1 text-sm opacity-70">This makes your brand&apos;s private, locked space.</p>
          <form action={createBrand} className="mt-4 flex gap-2">
            <input
              name="name"
              required
              maxLength={120}
              placeholder="Brand name"
              className="flex-1 rounded-lg border border-current/20 bg-transparent px-4 py-2 outline-none focus:border-current/60"
            />
            <button className="rounded-lg bg-foreground px-4 py-2 font-medium text-background">Create</button>
          </form>
        </section>
      )}

      <form action={signOut} className="mt-10">
        <button className="text-sm underline opacity-70 hover:opacity-100">Sign out</button>
      </form>
    </>
  );
}

export default function AppHome() {
  return (
    <main className="mx-auto w-full max-w-xl flex-1 px-6 py-20">
      <h1 className="text-3xl font-semibold tracking-tight">Welcome to Meravo</h1>
      <Suspense fallback={<p className="mt-2 opacity-70">Loading your brands…</p>}>
        <Workspace />
      </Suspense>
    </main>
  );
}
