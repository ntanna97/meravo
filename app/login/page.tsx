import { Suspense } from "react";
import Link from "next/link";
import { LoginForm } from "./login-form";
import { Wordmark, Icon } from "@/components/identity";
export const metadata = { title: "Sign in · Meravo" };
async function LinkFeedback({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  return params.error ? (
    <p className="action-error mt-5" role="alert">
      That sign-in link could not be used. It may have expired or already been
      opened. Request a fresh link below.
    </p>
  ) : null;
}
export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <main className="login-layout">
      <section className="login-story">
        <Wordmark light />
        <div>
          <span className="eyebrow">The growth practice</span>
          <h2>
            A little more clarity.
            <br />
            <em>A lot more possibility.</em>
          </h2>
          <p>
            Your brand knowledge, creative direction and commercial evidence.
            Together in one considered workspace.
          </p>
        </div>
        <small>MERAVO / GROWTH, WITH EVIDENCE.</small>
      </section>
      <section className="login-panel">
        <div>
          <p className="eyebrow">Your next good move starts here</p>
          <h1>Welcome back.</h1>
          <p>
            Enter your work email. We&apos;ll send a secure link to open your
            workspace — no password to remember.
          </p>
          <Suspense fallback={null}>
            <LinkFeedback searchParams={searchParams} />
          </Suspense>
          <LoginForm />
          <p className="login-trust">
            <Icon name="review" /> Your brand&apos;s workspace stays private.
          </p>
          <Link className="login-back" href="/">
            ← Back to Meravo
          </Link>
        </div>
      </section>
    </main>
  );
}
