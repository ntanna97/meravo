import { Status } from "@/components/status";
import type { PredictionCheck } from "@/lib/market/prediction";
import { MIN_VIEWS } from "@/lib/market/prediction";

const k = (n: number) => new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(n);

/** "Prediction vs what happened" for one idea, from its creators' videos in the brand's TikTok Shop upload (Step 50). */
export function PredictionCheckLine({ check }: { check: PredictionCheck }) {
  if (check.status === "not_scored") return null;
  const head = <span className="font-semibold">Prediction check:</span>;
  let body: React.ReactNode;
  let tone = "bg-current/5";
  if (check.status === "no_posts") body = <>waiting for a creator to post a video for this idea{check.predicted !== null && <> (predicted {check.predicted}×)</>}.</>;
  else if (check.status === "no_sales_data") body = <>posted. Results appear once those videos are in your next TikTok Shop video upload (Weekly briefs page).</>;
  else if (check.status === "too_early") body = <>too early to tell: {k(check.views)} views so far, needs {k(MIN_VIEWS)}.</>;
  else {
    tone = check.verdict === "right" ? "bg-emerald-500/10" : check.verdict === "wrong" ? "bg-amber-500/10" : "bg-current/5";
    body = (
      <>
        {check.predicted !== null ? <>predicted <strong>{check.predicted}×</strong> → actually <strong>{check.actual}×</strong> your average</> : <>actually <strong>{check.actual}×</strong> your average (not scored when written)</>}
        <span className="opacity-70"> · {check.videos} video{check.videos === 1 ? "" : "s"}, {k(check.views)} views</span>
        {check.verdict === "right" && <> · <Status tone="good">called it</Status></>}
        {check.verdict === "wrong" && <> · <Status tone="warn">missed</Status></>}
      </>
    );
  }
  return <p className={`mt-2 rounded-lg px-3 py-2 text-xs ${tone}`}>{head} {body}</p>;
}
