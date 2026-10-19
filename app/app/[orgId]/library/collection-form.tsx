"use client";

import { useState } from "react";
import { ActionForm } from "@/components/action-form";
import { estimateCostUsd, parseTerms } from "@/lib/content/apify";
import { buttonClass, inputClass } from "@/lib/ui";
import { createCollection } from "./actions";

export function CollectionForm({ orgId, budgetLeft }: { orgId: string; budgetLeft: number }) {
  const [type, setType] = useState<"hashtag" | "keyword">("hashtag");
  const [terms, setTerms] = useState("");
  const [perTerm, setPerTerm] = useState(50);
  const [depth, setDepth] = useState<"standard" | "deep">("standard");
  const parsed = parseTerms(terms, type);
  const estimate = estimateCostUsd({ terms: parsed, per_term: perTerm, depth });

  return (
    <ActionForm action={createCollection.bind(null, orgId)} className="mt-4 grid gap-4 sm:grid-cols-2">
      <label className="text-sm sm:col-span-2">
        <span className="font-medium">Search by</span>
        <select name="query_type" value={type} onChange={(e) => setType(e.target.value as "hashtag" | "keyword")} className={`${inputClass} mt-1`}>
          <option value="hashtag">Hashtags (e.g. #niacinamide)</option>
          <option value="keyword">Keywords (e.g. barrier cream for dry skin)</option>
        </select>
      </label>
      <label className="text-sm sm:col-span-2">
        <span className="font-medium">{type === "hashtag" ? "Hashtags" : "Keywords"} (up to 10, one per line or comma-separated)</span>
        <textarea name="terms" rows={3} value={terms} onChange={(e) => setTerms(e.target.value)} className={`${inputClass} mt-1`}
          placeholder={type === "hashtag" ? "#niacinamide\n#skinbarrier\n#tiktokmademebuyitskincare" : "barrier cream review\nniacinamide serum before after"} />
        {parsed.length > 0 && <span className="mt-1 block opacity-60">Will search: {parsed.map((t) => (type === "hashtag" ? `#${t}` : `“${t}”`)).join(", ")}</span>}
      </label>
      <label className="text-sm">
        <span className="font-medium">Videos per {type === "hashtag" ? "hashtag" : "keyword"}</span>
        <select name="per_term" value={perTerm} onChange={(e) => setPerTerm(Number(e.target.value))} className={`${inputClass} mt-1`}>
          {[10, 25, 50, 100, 200].map((n) => <option key={n} value={n}>{n}</option>)}
        </select>
      </label>
      <label className="text-sm">
        <span className="font-medium">Detail level</span>
        <select name="depth" value={depth} onChange={(e) => setDepth(e.target.value as "standard" | "deep")} className={`${inputClass} mt-1`}>
          <option value="standard">Standard: stats, captions, creator, spoken script</option>
          <option value="deep">Deep: + top 20 comments, AI transcripts</option>
        </select>
      </label>
      {type === "keyword" && (
        <>
          <label className="text-sm">
            <span className="font-medium">Order</span>
            <select name="sort" className={`${inputClass} mt-1`} defaultValue="most_liked">
              <option value="relevant">Most relevant</option>
              <option value="most_liked">Most liked</option>
              <option value="latest">Newest</option>
            </select>
          </label>
          <label className="text-sm">
            <span className="font-medium">Posted in</span>
            <select name="date_range" className={`${inputClass} mt-1`} defaultValue="3_months">
              <option value="all">Any time</option>
              <option value="week">Past week</option>
              <option value="month">Past month</option>
              <option value="3_months">Past 3 months</option>
              <option value="6_months">Past 6 months</option>
            </select>
          </label>
        </>
      )}
      <label className="text-sm sm:col-span-2">
        <span className="font-medium">Name (optional)</span>
        <input name="name" maxLength={120} className={`${inputClass} mt-1`} placeholder="e.g. Barrier repair category scan" />
      </label>
      <p className="text-sm sm:col-span-2">
        Up to <strong>{parsed.length * perTerm}</strong> videos · estimated cost <strong>${estimate.toFixed(2)}</strong>
        <span className="opacity-60"> · ${budgetLeft.toFixed(2)} of this month&apos;s collection budget left</span>
        {estimate > budgetLeft && <span className="block text-amber-600">That&apos;s more than the budget left. Lower the numbers.</span>}
      </p>
      <button disabled={parsed.length === 0 || estimate > budgetLeft} className={`${buttonClass} sm:col-span-2`}>
        Collect videos
      </button>
    </ActionForm>
  );
}
