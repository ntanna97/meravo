"use client";

import Link from "next/link";
import { Wordmark } from "@/components/identity";

// This boundary also covers failures in the brand layout itself.
export default function WorkspaceError({ retry }: { error: unknown; retry: () => void }) {
  return <main className="brand-picker"><Wordmark/><div className="empty-state" role="alert"><p className="eyebrow">Workspace unavailable</p><h1>Let&apos;s try that again.</h1><p className="mt-5">We couldn&apos;t open your workspace. Please try again, or return to sign in if your session has ended.</p><div className="flex flex-wrap gap-3"><button className="primary-button" onClick={retry}>Try again</button><Link href="/login" className="secondary-button">Return to sign in</Link></div></div></main>;
}
