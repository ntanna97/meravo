import Link from "next/link";
import { Wordmark } from "@/components/identity";
export default function NotFound() {
  return (
    <main className="brand-picker">
      <Wordmark />
      <p className="eyebrow mt-16">Page unavailable</p>
      <h1>Let&apos;s get you back on track.</h1>
      <p className="mt-5 mb-7">
        This page doesn&apos;t exist, or you don&apos;t have access to it.
      </p>
      <Link href="/app" className="primary-button">
        Return to your brands →
      </Link>
    </main>
  );
}
