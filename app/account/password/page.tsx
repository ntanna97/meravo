import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { Wordmark } from "@/components/identity";
import { PasswordForm } from "./password-form";

export const metadata = { title: "Set your password · Meravo" };

async function Gate() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user || user.is_anonymous) redirect("/login");
  return (
    <>
      <p>Signed in as {user.email}. After this, sign in with your email and this password. No email needed.</p>
      <PasswordForm />
    </>
  );
}

export default function SetPasswordPage() {
  return (
    <main className="login-layout">
      <section className="login-panel" style={{ gridColumn: "1 / -1" }}>
        <div>
          <Wordmark />
          <p className="eyebrow mt-10">YOUR ACCOUNT</p>
          <h1>Choose a password.</h1>
          <Suspense fallback={null}>
            <Gate />
          </Suspense>
          <Link className="login-back" href="/app">← Back to your brands</Link>
        </div>
      </section>
    </main>
  );
}
