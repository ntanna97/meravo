"use client";

import { useState, useSyncExternalStore } from "react";

const noop = () => () => {};

/** Shows the full share link for this site and copies it. */
export function CopyLink({ path }: { path: string }) {
  const origin = useSyncExternalStore(noop, () => window.location.origin, () => "");
  const url = `${origin}${path}`;
  const [copied, setCopied] = useState(false);
  return (
    <span className="flex min-w-0 flex-1 items-center gap-2">
      <input readOnly value={url} onFocus={(e) => e.currentTarget.select()} className="min-w-0 flex-1 rounded-lg border border-current/20 bg-transparent px-2 py-1 text-xs" aria-label="Share link" />
      <button type="button" className="secondary-button" onClick={async () => { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 2000); }}>
        {copied ? "Copied" : "Copy"}
      </button>
    </span>
  );
}
