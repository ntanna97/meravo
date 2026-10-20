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
        <p className="eyebrow">Workspace unavailable</p>
        <h1>We couldn&apos;t load this page.</h1>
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
