"use client";

import { toCsv } from "@/lib/skills/csv";

export function DownloadCsv({ name, filename, rows }: { name: string; filename: string; rows: Record<string, string | number>[] }) {
  return (
    <button
      type="button"
      className="secondary-button h-auto max-w-full text-left text-sm whitespace-normal"
      onClick={() => {
        const url = URL.createObjectURL(new Blob([toCsv(rows)], { type: "text/csv;charset=utf-8" }));
        const a = document.createElement("a");
        a.href = url;
        a.download = filename;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }}
    >
      {name} ({rows.length})
    </button>
  );
}
