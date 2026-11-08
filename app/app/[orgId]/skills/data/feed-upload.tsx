"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Papa from "papaparse";
import { feedById, mapHeaders, toNum } from "@/lib/skills/feeds";
import { saveFeedUpload, switchToSample } from "../actions";

export function FeedUpload({ orgId, feedId, usingUpload, demo }: { orgId: string; feedId: string; usingUpload: boolean; demo: boolean }) {
  const router = useRouter();
  const [msg, setMsg] = useState<{ tone: "error" | "ok"; text: string } | null>(null);
  const [pending, start] = useTransition();
  const feed = feedById(feedId)!;

  function onFile(file: File) {
    setMsg(null);
    Papa.parse<Record<string, string>>(file, {
      header: true,
      skipEmptyLines: true,
      complete: (res) => {
        const headers = res.meta.fields ?? [];
        const { map, missing } = mapHeaders(feed, headers);
        if (missing.length) {
          setMsg({ tone: "error", text: `This file is missing: ${missing.join(", ")}. Check it's the "${feed.name}" export.` });
          return;
        }
        const rows = res.data.map((r) => {
          const o: Record<string, string | number> = {};
          for (const c of feed.columns) {
            const v = map[c.key] === undefined ? "" : r[map[c.key]];
            o[c.key] = c.type === "num" ? toNum(v) : String(v ?? "").trim();
          }
          return o;
        });
        start(async () => {
          const out = await saveFeedUpload(orgId, feedId, file.name, rows);
          if (out.error) setMsg({ tone: "error", text: out.error });
          else {
            setMsg({ tone: "ok", text: `Saved ${rows.length.toLocaleString()} rows. Skills using this feed now run on your data.` });
            router.refresh();
          }
        });
      },
      error: () => setMsg({ tone: "error", text: "Couldn't read that file. Save it as CSV and try again." }),
    });
  }

  if (demo) return <p className="text-xs opacity-60">The demo brand always runs on the sample.</p>;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-3">
        <label className="secondary-button cursor-pointer text-sm">
          {pending ? "Saving…" : "Upload CSV"}
          <input type="file" accept=".csv,text/csv" className="sr-only" disabled={pending}
            onChange={(e) => { const f = e.target.files?.[0]; if (f) onFile(f); e.target.value = ""; }} />
        </label>
        {usingUpload && (
          <button type="button" className="link-button text-sm" disabled={pending}
            onClick={() => start(async () => { const out = await switchToSample(orgId, feedId); if (out.error) setMsg({ tone: "error", text: out.error }); else router.refresh(); })}>
            Switch back to the sample
          </button>
        )}
      </div>
      {msg && <p role={msg.tone === "error" ? "alert" : "status"} className={`text-sm ${msg.tone === "error" ? "action-error" : "text-emerald-700"}`}>{msg.text}</p>}
    </div>
  );
}
