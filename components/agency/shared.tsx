import Link from "next/link";
import type { ReactNode } from "react";
import type { SetState } from "@/lib/agency/changes";
import type { Tone } from "@/components/status";

export const STATE: Record<SetState, { word: string; tone: Tone }> = {
  to_approve: { word: "Waiting for approval", tone: "warn" }, to_apply: { word: "Approved, to apply", tone: "accent" },
  applied: { word: "Applied", tone: "good" }, rejected: { word: "Rejected", tone: "neutral" },
};

export const usd = (v: number) => `$${Math.round(v).toLocaleString("en-US")}`;
export const pctOf = (v: number | null) => (v === null ? "–" : `${Math.round(v * 100)}%`);

/** Shown on every agency page until the database step has been done. */
export function SetupNeeded() {
  return (
    <p className="mt-6 rounded-xl p-5 text-sm" style={{ background: "var(--well)" }}>
      One database step is still waiting, so nothing can be saved here yet. Paste <code>supabase/migrations/20261112000000_agency_os.sql</code> into the Supabase SQL Editor and run it, then reload this page.
    </p>
  );
}

/** Shown when a page needs the client's own numbers and only has the sample. */
export function NeedsData({ orgId, what, children }: { orgId: string; what: string; children?: ReactNode }) {
  return (
    <div className="mt-6 rounded-xl p-5 text-sm" style={{ background: "var(--well)" }}>
      <p><strong>{what}</strong> isn&apos;t in yet, so there is nothing here to act on. Meravo never proposes changes from sample numbers.</p>
      {children}
      <p className="mt-3 flex flex-wrap gap-3">
        <Link href={`/app/${orgId}/connections`} className="secondary-button">Connect the ad accounts</Link>
        <Link href={`/app/${orgId}/data#ad-reports`} className="secondary-button">Upload the reports</Link>
      </p>
    </div>
  );
}
