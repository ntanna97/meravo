"use client";
import Link from "next/link";
export default function Error({
  retry,
}: {
  error: unknown;
  retry: () => void;
}) {
  return (
    <main id="workspace-content" tabIndex={-1} className="workspace-page">
      <div className="empty-state" role="alert">
        <h1>This page didn&apos;t load</h1>
        <p className="mt-4">
          Please try again. If this continues, return to your brands and reopen
          the workspace.
        </p>
        <div className="flex flex-wrap gap-3">
          <button className="primary-button" onClick={retry}>
            Try again
          </button>
          <Link href="/app" className="secondary-button">
            Your brands
          </Link>
        </div>
      </div>
    </main>
  );
}
