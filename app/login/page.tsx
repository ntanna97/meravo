import { Suspense } from "react";
import Image from "next/image";
import campaign from "@/public/images/meravo-campaign-still-life.png";
import Link from "next/link";
import { LoginForm } from "./login-form";
import { DemoButton } from "@/app/demo/demo-button";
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
      That link could not be used. It may have expired or already been
      opened. Sign in with your password, or ask for a fresh link below.
    </p>
  ) : null;
}
export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <main className="login-layout">
      <section className="login-story">
        <Wordmark light />
        <div className="login-campaign">
          <Image
            src={campaign}
            alt=""
            fill
            sizes="(max-width: 700px) 100vw, 50vw"
            placeholder="blur"
          />
        </div>
        <div>
          <span className="eyebrow">BUILT FOR TIKTOK SHOP</span>
          <h2>
            Know what to film,
            <br />
            fund and scale next.
          </h2>
          <p>
            Your TikTok Shop sales, creator videos, claims and tests in one
            workspace, so every decision comes with its evidence.
          </p>
        </div>
        <small>MERAVO / GROWTH, WITH EVIDENCE.</small>
      </section>
      <section className="login-panel">
        <div>
          <p className="eyebrow">SIGN IN</p>
          <h1>Open your workspace.</h1>
          <p>Sign in with your work email and password.</p>
          <Suspense fallback={null}>
            <LinkFeedback searchParams={searchParams} />
          </Suspense>
          <LoginForm />
          <div className="login-demo">
            <p className="eyebrow">JUST LOOKING?</p>
            <p>Explore a sample beauty brand with eight weeks of TikTok Shop data. No sign-up needed.</p>
            <div className="mt-3">
              <DemoButton className="secondary-button" label="Try the demo brand" />
            </div>
          </div>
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
