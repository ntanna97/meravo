import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { BrandTabs } from "@/components/brand-tabs";
import { ActionForm } from "@/components/action-form";
import { buttonClass, inputClass } from "@/lib/ui";
import { label } from "@/lib/content/tags";
import {
  CREDENTIALS,
  DECISIONS,
  RUBRIC,
  RUBRIC_VERSION,
} from "@/lib/content/review";
import { addMyselfAsReviewer, setReviewerActive } from "./actions";
import { ReviewTabs } from "./review-tabs";

export const metadata = { title: "Expert review · Meravo" };

type QueueRow = {
  video_id: string;
  caption: string | null;
  author_handle: string | null;
  engagement_rate: number | null;
  views: number | null;
  ai_confidence: number | null;
  hook_type: string | null;
  format: string | null;
  review_decision: string | null;
  reviewed_at: string | null;
};
type Reviewer = {
  id: string;
  user_id: string;
  display_name: string;
  credential: string;
  active: boolean;
};

const compact = (n: number | null) =>
  n === null
    ? "–"
    : new Intl.NumberFormat("en-US", {
        notation: "compact",
        maximumFractionDigits: 1,
      }).format(n);

async function Review({
  params,
  searchParams,
}: {
  params: Promise<{ orgId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { orgId } = await params;
  const sp = await searchParams;
  const done = sp.done === "1";
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  const me = auth.user?.id;

  const [
    { data: org, error: orgError },
    { data: membership, error: membershipError },
    { data: reviewers, error: reviewersError },
    { data: todo, error: todoError },
    { data: finished, error: finishedError },
  ] = await Promise.all([
    supabase
      .from("organizations")
      .select("id, name")
      .eq("id", orgId)
      .maybeSingle(),
    supabase
      .from("memberships")
      .select("role")
      .eq("org_id", orgId)
      .eq("user_id", me ?? "")
      .maybeSingle(),
    supabase
      .from("org_reviewers")
      .select("id, user_id, display_name, credential, active")
      .eq("org_id", orgId)
      .order("created_at"),
    supabase.rpc("review_queue", { p_org: orgId, p_done: false, p_limit: 100 }),
    supabase.rpc("review_queue", { p_org: orgId, p_done: true, p_limit: 100 }),
  ]);
  if (
    [orgError, membershipError, reviewersError, todoError, finishedError].some(
      Boolean,
    )
  )
    throw new Error("Could not load this workspace view");
  if (!org) notFound();
  const isOwner = membership?.role === "owner";
  const roster = (reviewers ?? []) as Reviewer[];
  const mine = roster.find((r) => r.user_id === me);
  const amReviewer = !!mine?.active;
  const rows = ((done ? finished : todo) ?? []) as QueueRow[];
  const todoCount = (todo ?? []).length;
  const doneCount = (finished ?? []).length;

  return (
    <>
      <BrandTabs orgId={orgId} orgName={org.name} active="review" />
      <h1 className="mt-6 text-3xl font-semibold tracking-tight">
        Expert review
      </h1>
      <ReviewTabs orgId={orgId} active="labels" />
      <p className="mt-2 max-w-2xl text-sm opacity-70">
        The AI labels every library video from text alone. Experts check those
        labels here. An expert&apos;s answer always replaces the AI&apos;s for
        your brand, and every review is kept in the history. Videos the AI was
        least sure about come first.
      </p>

      {sp.all_done === "1" && (
        <p className="mt-4 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-2 text-sm">
          Queue cleared. Every labelled video has been checked.
        </p>
      )}

      <section className="mt-8 rounded-xl border border-current/15 p-5">
        <h2 className="text-lg font-semibold">Reviewers</h2>
        {roster.length === 0 ? (
          <p className="mt-2 text-sm opacity-70">No reviewers yet.</p>
        ) : (
          <ul className="mt-3 divide-y divide-current/10 text-sm">
            {roster.map((r) => (
              <li
                key={r.id}
                className="flex flex-wrap items-center justify-between gap-2 py-2"
              >
                <span>
                  <span className="font-medium">{r.display_name}</span>
                  <span className="opacity-60">
                    {" "}
                    ·{" "}
                    {CREDENTIALS[r.credential as keyof typeof CREDENTIALS] ??
                      r.credential}
                  </span>
                  {!r.active && (
                    <span className="ml-2 text-amber-600">paused</span>
                  )}
                  {r.user_id === me && (
                    <span className="opacity-60"> (you)</span>
                  )}
                </span>
                {isOwner && (
                  <ActionForm
                    action={setReviewerActive.bind(
                      null,
                      orgId,
                      r.id,
                      !r.active,
                    )}
                  >
                    <button className="text-xs underline opacity-70">
                      {r.active ? "Pause" : "Restore"}
                    </button>
                  </ActionForm>
                )}
              </li>
            ))}
          </ul>
        )}
        {isOwner ? (
          <details className="mt-4" open={!mine}>
            <summary className="cursor-pointer text-sm font-medium">
              {mine
                ? "Change my reviewer details"
                : "+ Add myself as a reviewer"}
            </summary>
            <ActionForm
              action={addMyselfAsReviewer.bind(null, orgId)}
              className="mt-3 flex flex-wrap items-end gap-3 text-sm"
            >
              <label className="flex flex-col gap-1">
                <span className="opacity-70">Name reviewers see</span>
                <input
                  name="display_name"
                  required
                  maxLength={80}
                  defaultValue={mine?.display_name ?? ""}
                  className={inputClass}
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="opacity-70">Credential</span>
                <select
                  name="credential"
                  defaultValue={mine?.credential ?? "brand_team"}
                  className={inputClass}
                >
                  {Object.entries(CREDENTIALS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
              <button className={buttonClass}>Save</button>
            </ActionForm>
            <p className="mt-2 text-xs opacity-60">
              Inviting other experts by email comes with team invites. For now,
              the owner can review.
            </p>
          </details>
        ) : (
          !amReviewer && (
            <p className="mt-3 text-sm opacity-70">
              Only the brand owner can add reviewers. Ask them to add you here.
            </p>
          )
        )}
      </section>

      <section className="mt-8">
        <div className="flex gap-4 text-sm">
          <Link
            href="?"
            className={!done ? "font-semibold underline" : "opacity-70"}
          >
            To review ({todoCount}
            {todoCount === 100 ? "+" : ""})
          </Link>
          <Link
            href="?done=1"
            className={done ? "font-semibold underline" : "opacity-70"}
          >
            Reviewed ({doneCount}
            {doneCount === 100 ? "+" : ""})
          </Link>
        </div>
        {rows.length === 0 ? (
          <p className="mt-4 text-sm opacity-60">
            {done
              ? "Nothing reviewed yet."
              : "Nothing to review yet. Once your Content library has a collection, the AI labels each video and the ones it was least sure about show up here first."}
          </p>
        ) : (
          <ul className="mt-3 divide-y divide-current/10 rounded-xl border border-current/15 text-sm">
            {rows.map((r) => (
              <li key={r.video_id}>
                <Link
                  href={`/app/${orgId}/library/${r.video_id}${amReviewer && !done ? "?review=1" : ""}`}
                  className="flex flex-wrap items-baseline justify-between gap-3 px-4 py-3 hover:bg-current/5"
                >
                  <span className="min-w-0 flex-1">
                    <span className="line-clamp-1">
                      {r.caption || "(no caption)"}
                    </span>
                    <span className="block text-xs opacity-60">
                      @{r.author_handle ?? "?"} · {compact(r.views)} views ·{" "}
                      {label("hook_type", r.hook_type)} hook ·{" "}
                      {label("format", r.format)}
                    </span>
                  </span>
                  <span className="shrink-0 text-xs opacity-70">
                    {done
                      ? `${DECISIONS[r.review_decision as keyof typeof DECISIONS] ?? r.review_decision} · ${r.reviewed_at ? new Date(r.reviewed_at).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : ""}`
                      : r.ai_confidence === null
                        ? "AI confidence –"
                        : `AI ${Math.round(Number(r.ai_confidence) * 100)}% sure`}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <details className="mt-8 rounded-xl border border-current/15 p-5 text-sm">
        <summary className="cursor-pointer font-medium">
          The rubric (version {RUBRIC_VERSION})
        </summary>
        <dl className="mt-3 space-y-2">
          {Object.entries(RUBRIC).map(([k, v]) => (
            <div key={k}>
              <dt className="font-medium">
                {
                  {
                    hook_type: "Hook",
                    format: "Format",
                    demo_style: "Demo",
                    cta: "Call to action",
                    creator_type: "Creator",
                    tone: "Tone",
                    claim_types: "Claims",
                  }[k]
                }
              </dt>
              <dd className="opacity-70">{v}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-3 text-xs opacity-60">
          Every review records which rubric version it used.
        </p>
      </details>
    </>
  );
}

export default function ReviewPage(props: PageProps<"/app/[orgId]/review">) {
  return (
    <main id="workspace-content" tabIndex={-1} className="workspace-page">
      <Suspense fallback={<p className="opacity-70">Loading reviews…</p>}>
        <Review params={props.params} searchParams={props.searchParams} />
      </Suspense>
    </main>
  );
}
