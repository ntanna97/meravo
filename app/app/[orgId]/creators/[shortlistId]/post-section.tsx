import { ActionForm } from "@/components/action-form";
import { CopyButton } from "@/components/copy-button";
import { inputClass } from "@/lib/ui";
import { clock, fixMessage, VERDICTS, type PostFinding, type Verdict } from "@/lib/creators/compliance";
import { addPost, recheckPost } from "../actions";

export type PostRow = { id: string; url: string; created_at: string };
export type CheckRow = {
  id: string; post_id: string; status: string; verdict: Verdict | null; findings: PostFinding[]; summary: string | null;
  error: string | null; posted_by: string | null; created_at: string; completed_at: string | null;
};

const WHERE: Record<string, string> = { caption: "Caption", spoken: "Said", screen: "On screen", platform: "TikTok" };
const TONE: Record<string, string> = {
  good: "bg-emerald-600 text-white",
  warn: "bg-amber-100 text-amber-900 border border-amber-300",
  bad: "bg-red-700 text-white",
};
const LEVEL: Record<string, string> = { take_down: "Take down", fix: "Fix", check: "Look" };

/** "Posted video check" for one creator × product: paste the link, see the verdict, copy a fix request. */
export function PostSection({
  orgId, shortlistId, creatorId, productId, hypothesisId, handle, brand, product, posts, checks,
}: {
  orgId: string; shortlistId: string; creatorId: string; productId: string; hypothesisId: string;
  handle: string; brand: string; product: string; posts: PostRow[]; checks: CheckRow[];
}) {
  return (
    <section className="mt-4 rounded-lg border border-current/15 p-4">
      <h3 className="font-semibold">Posted video check</h3>
      <p className="mt-1 text-sm opacity-80">
        Paste @{handle}&apos;s TikTok link. Meravo reads the caption and listens to the video for medical wording, your words to avoid,
        unbacked &ldquo;clinically proven&rdquo; and a missing #ad label. About 10 cents a check; the video file is deleted straight after.
      </p>
      <ActionForm action={addPost.bind(null, orgId, shortlistId, creatorId, productId, hypothesisId)} className="mt-3 flex flex-wrap items-end gap-2">
        <input name="url" required maxLength={300} aria-label="TikTok video link" placeholder="https://www.tiktok.com/@name/video/…" className={`${inputClass} w-full max-w-md`} />
        <button className="primary-button">Check this video</button>
      </ActionForm>

      {posts.map((p) => {
        const mine = checks.filter((c) => c.post_id === p.id);
        const latest = mine[0] ?? null;
        const running = latest?.status === "pending" || latest?.status === "running";
        const v = latest?.verdict ? VERDICTS[latest.verdict] : null;
        const msg = latest?.verdict ? fixMessage({ handle, brand, product, verdict: latest.verdict, findings: latest.findings }) : null;
        return (
          <div key={p.id} className="mt-4 border-t border-current/10 pt-3 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <a href={p.url} target="_blank" rel="noopener noreferrer nofollow" className="break-all underline">{p.url}</a>
              <span className="flex flex-wrap items-center gap-2">
                {v && <span className={`rounded-full px-3 py-0.5 text-xs font-semibold ${TONE[v.tone]}`}>{v.label}</span>}
                {!running && (
                  <ActionForm action={recheckPost.bind(null, orgId, shortlistId, creatorId, p.id)}>
                    <button className="secondary-button">{latest ? "Check again" : "Check"}</button>
                  </ActionForm>
                )}
              </span>
            </div>
            {running && <p className="mt-2 opacity-80">Checking… this takes a minute or two.</p>}
            {latest && (latest.status === "failed" || latest.status === "blocked") && <p className="mt-2 text-red-700">That check didn&apos;t finish: {latest.error}</p>}
            {latest?.status === "completed" && v && (
              <>
                <p className="mt-2">{v.advice}</p>
                {latest.summary && <p className="mt-1 opacity-80">What happens: {latest.summary}</p>}
                {latest.findings.length > 0 && (
                  <ul className="mt-2 space-y-1">
                    {latest.findings.map((f, i) => (
                      <li key={i} className="flex gap-2">
                        <span className={`shrink-0 rounded px-1.5 text-xs font-semibold ${f.level === "take_down" ? TONE.bad : f.level === "fix" ? TONE.warn : "bg-current/10"}`}>{LEVEL[f.level]}</span>
                        <span>
                          <span className="opacity-70">{WHERE[f.source]}{f.at_s !== null ? ` at ${clock(f.at_s)}` : ""}: </span>
                          {f.message}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
                {msg && (
                  <details className="mt-3">
                    <summary className="cursor-pointer font-medium">Message asking @{handle} to fix it</summary>
                    <textarea readOnly rows={10} value={msg} aria-label="Message to the creator" className={`${inputClass} mt-2 w-full`} />
                    <div className="mt-2 flex items-center gap-3">
                      <CopyButton text={msg} label="Copy message" />
                      <span className="text-xs opacity-70">Meravo never sends it. Send it yourself, then press &ldquo;Check again&rdquo; once they&apos;ve fixed it.</span>
                    </div>
                  </details>
                )}
                <p className="mt-2 text-xs opacity-70">
                  Checked {new Date(latest.completed_at ?? latest.created_at).toLocaleString("en-US", { timeZone: "America/New_York", dateStyle: "medium", timeStyle: "short" })}.
                  {" "}This is a helpful check, not legal advice.
                </p>
              </>
            )}
          </div>
        );
      })}
    </section>
  );
}
