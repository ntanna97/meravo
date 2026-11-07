import Link from "next/link";
import { Wordmark } from "@/components/identity";
export default function NotFound() {
  return (
    <main className="brand-picker">
      <Wordmark />
      <h1>We can&apos;t find that page</h1>
      <p className="mt-5 mb-7">
        This page doesn&apos;t exist, or you don&apos;t have access to it.
      </p>
      <Link href="/app" className="primary-button">
        Back to your brands
      </Link>
    </main>
  );
}
