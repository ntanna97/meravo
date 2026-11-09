import { VideoThumb } from "@/components/video-thumb";

export type MarketVideo = { id: string; url: string; caption: string | null; author_handle: string | null; views: number | null; posted_at: string | null; cover_url?: string | null };

const n0 = (n: number | null | undefined) => (n === null || n === undefined ? "–" : new Intl.NumberFormat("en-US", { notation: "compact" }).format(n));
const day = (s: string | null) => (s ? new Date(s).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "America/New_York" }) : "");

/** One public video: who posted it, when, views, and a link to watch it on TikTok. */
export function MarketVideoLink({ v }: { v: MarketVideo }) {
  const safe = /^https:\/\/(www\.)?tiktok\.com\//.test(v.url) ? v.url : null;
  const label = (v.caption ?? "").replace(/\s+/g, " ").slice(0, 70) || "Video";
  return (
    <span className="flex items-center gap-3">
      <VideoThumb cover={v.cover_url} handle={v.author_handle} size="xs" />
      <span className="min-w-0">
        {v.author_handle && <span className="font-medium">@{v.author_handle} </span>}
        {safe ? <a href={safe} target="_blank" rel="noopener noreferrer" className="underline">{label} ↗</a> : label}
        <span className="opacity-60"> · {day(v.posted_at)} · {n0(v.views)} views</span>
      </span>
    </span>
  );
}
