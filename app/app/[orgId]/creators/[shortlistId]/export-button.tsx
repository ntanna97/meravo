"use client";

import { toCsv } from "@/lib/creators/match";

// Builds the CSV in the browser from rows the page already loaded (nothing is sent anywhere).
export function ExportButton({ rows, fileName }: { rows: Record<string, string | number | null>[]; fileName: string }) {
  function download() {
    const blob = new Blob(["﻿" + toCsv(rows)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    a.click();
    URL.revokeObjectURL(url);
  }
  return (
    <button onClick={download} disabled={!rows.length} className="rounded-lg border border-current/30 px-4 py-2 text-sm font-medium disabled:opacity-60">
      Export shortlist (CSV)
    </button>
  );
}
